"""网易云音乐API服务主程序

提供网易云音乐相关API服务，包括：
- 歌曲信息获取
- 音乐搜索
- 歌单和专辑详情
- 音乐下载
- 健康检查
"""

import logging
import os
import sys
import re
import sqlite3
import tempfile
import time
import secrets
import requests
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Any, Optional, Tuple
from urllib.parse import parse_qs, quote, urljoin, urlsplit
from . import usage
from .runtime_storage import DB_HINT
from .access import access, configure_access, guard_access, current_user, login_required
from flask import Flask, g, request, send_file, send_from_directory, Response

try:
    from .music_api import (
        NeteaseAPI, APIException, QualityLevel,
        url_v1, name_v1, lyric_v1, search_music,
        playlist_detail, album_detail, artist_songs, toplist_detail,
        load_cookies,
    )
    from .music_downloader import MusicDownloader, DownloadException, AudioFormat
except ImportError as e:
    print(f"导入模块失败: {e}")
    print("请确保所有依赖模块存在且可用")
    sys.exit(1)


@dataclass
class APIConfig:
    """API配置类"""
    host: str = '0.0.0.0'
    port: int = 5000
    debug: bool = False
    downloads_dir: str = os.getenv('DOWNLOADS_DIR', 'downloads')
    max_file_size: int = 500 * 1024 * 1024  # 500MB
    request_timeout: int = 30
    log_level: str = 'INFO'


class APIResponse:
    """API响应工具类"""
    
    @staticmethod
    def success(data: Any = None, message: str = 'success', status_code: int = 200) -> Tuple[Dict[str, Any], int]:
        """成功响应"""
        response = {
            'status': status_code,
            'success': True,
            'message': message
        }
        if data is not None:
            response['data'] = data
        return response, status_code
    
    @staticmethod
    def error(message: str, status_code: int = 400, error_code: str = None) -> Tuple[Dict[str, Any], int]:
        """错误响应"""
        response = {
            'status': status_code,
            'success': False,
            'message': message
        }
        if error_code:
            response['error_code'] = error_code
        return response, status_code


def service_failure(error: Exception, message: str):
    request_id = secrets.token_hex(8)
    category = 'service_error'
    cause = error
    seen = set()
    types = []
    while cause is not None and id(cause) not in seen:
        seen.add(id(cause))
        types.append(type(cause).__name__)
        if isinstance(cause, (requests.ConnectionError, requests.Timeout)):
            category = 'upstream_connection'
            message = '暂时连不上网易云音乐，请稍后重试'
        cause = cause.__cause__ or cause.__context__
    # Log diagnostic identifiers only; exceptions can embed credentials or URLs.
    logging.getLogger('music_api').error('request_id=%s endpoint=%s errors=%s',
                                         request_id, request.endpoint, '/'.join(types))
    body, status = APIResponse.error(message, 500, category)
    body['request_id'] = request_id
    return body, status


class MusicAPIService:
    """音乐API服务类"""
    
    def __init__(self, config: APIConfig):
        self.config = config
        self.logger = self._setup_logger()
        self.netease_api = NeteaseAPI()

        # 创建下载目录
        self.downloads_path = Path(config.downloads_dir).resolve()
        self.downloads_path.mkdir(parents=True, exist_ok=True)
        self.downloader = MusicDownloader(download_dir=str(self.downloads_path))

        self.logger.info(f"音乐API服务初始化完成，下载目录: {self.downloads_path.absolute()}")
    
    def _setup_logger(self) -> logging.Logger:
        """设置日志记录器"""
        logger = logging.getLogger('music_api')
        logger.setLevel(getattr(logging, self.config.log_level.upper()))
        
        if not logger.handlers:
            # 控制台处理器
            console_handler = logging.StreamHandler()
            console_formatter = logging.Formatter(
                '%(asctime)s - %(name)s - %(levelname)s - %(message)s'
            )
            console_handler.setFormatter(console_formatter)
            logger.addHandler(console_handler)
            
        return logger
    
    def _get_cookies(self) -> Dict[str, str]:
        """直接从 cookie.txt 读取并解析为 dict"""
        try:
            cookies = load_cookies()
            if not cookies:
                self.logger.warning("cookie.txt 为空或不存在，部分接口（VIP 音质）将不可用")
            return cookies
        except Exception as e:
            self.logger.error(f"读取 cookie.txt 异常: {e}")
            return {}
    
    def _extract_music_id(self, id_or_url: str) -> str:
        value = str(id_or_url).strip()
        if value.isascii() and value.isdecimal():
            return value
        if '://' not in value:
            value = 'https://' + value
        for hop in range(4):
            if any(ord(char) < 33 or char == chr(127) or char == chr(92) for char in value):
                return ''
            try:
                parts = urlsplit(value)
                if parts.scheme not in ('http', 'https') or parts.username is not None or parts.password is not None:
                    return ''
                if parts.port not in (None, 443 if parts.scheme == 'https' else 80):
                    return ''
            except ValueError:
                return ''
            if parts.hostname in ('music.163.com', 'y.music.163.com', 'm.music.163.com'):
                query = parts.query or parts.fragment.partition('?')[2]
                music_id = parse_qs(query).get('id', [''])[0]
                return music_id if music_id.isascii() and music_id.isdecimal() else ''
            if parts.hostname != '163cn.tv' or parts.scheme != 'https' or hop == 3:
                return ''
            with requests.get(value, allow_redirects=False, stream=True, timeout=5) as response:
                if not response.is_redirect:
                    return ''
                try:
                    value = urljoin(value, response.headers['Location'])
                except ValueError:
                    return ''
        return ''

    def _format_file_size(self, size_bytes: int) -> str:
        """格式化文件大小"""
        if size_bytes == 0:
            return "0B"
        
        units = ["B", "KB", "MB", "GB", "TB"]
        size = float(size_bytes)
        unit_index = 0
        
        while size >= 1024.0 and unit_index < len(units) - 1:
            size /= 1024.0
            unit_index += 1
        
        return f"{size:.2f}{units[unit_index]}"
    
    def _get_quality_display_name(self, quality: str) -> str:
        """获取音质显示名称"""
        quality_names = {
            'standard': "标准音质",
            'exhigh': "极高音质", 
            'lossless': "无损音质",
            'hires': "Hi-Res音质",
            'sky': "沉浸环绕声",
            'jyeffect': "高清环绕声",
            'jymaster': "超清母带",
            'vivid': "臻音全景声",
            'dolby': "杜比全景声"
        }
        return quality_names.get(quality, f"未知音质({quality})")
    
    def _validate_request_params(self, required_params: Dict[str, Any]) -> Optional[Tuple[Dict[str, Any], int]]:
        """验证请求参数"""
        for param_name, param_value in required_params.items():
            if not param_value:
                return APIResponse.error(f"参数 '{param_name}' 不能为空", 400)
        return None
    
    def _safe_get_request_data(self) -> Dict[str, Any]:
        """安全获取请求数据"""
        try:
            if request.method == 'GET':
                return dict(request.args)
            else:
                # 优先使用JSON数据，然后是表单数据
                json_data = request.get_json(silent=True) or {}
                form_data = dict(request.form)
                # 合并数据，JSON优先
                return {**form_data, **json_data}
        except Exception as e:
            self.logger.error(f"获取请求数据失败: {e}")
            return {}


def _trial_duration_seconds(trial_info: Any) -> Optional[float]:
    if not isinstance(trial_info, dict):
        return None
    start = trial_info.get('start', 0)
    end = trial_info.get('end')
    if isinstance(start, (int, float)) and isinstance(end, (int, float)) and end >= start:
        duration = end - start
        return round(duration / 1000 if duration > 1000 else duration, 2)
    return None


# 创建Flask应用和服务实例
config = APIConfig()
app = Flask(__name__, static_folder=None)
app.register_blueprint(access)
app.before_request(guard_access)
api_service = MusicAPIService(config)


def create_app(test_config: Optional[Dict[str, Any]] = None) -> Flask:
    """Configure the single Flask service and its mounted runtime paths."""
    app.config.from_mapping(
        TESTING=False,
        COOKIE_FILE=os.getenv('COOKIE_FILE', 'cookie.txt'),
        DOWNLOADS_DIR=config.downloads_dir,
        FRONTEND_DIST=os.getenv(
            'FRONTEND_DIST',
            str(Path(__file__).resolve().parent.parent / 'frontend' / 'dist'),
        ),
    )
    if test_config:
        app.config.update(test_config)

    try:
        app.config['USAGE_DATABASE'] = usage.database_path(app.config['DOWNLOADS_DIR'])
        usage.initialize(app)
        configure_access(app)
    except (sqlite3.Error, OSError, RuntimeError):
        app.logger.error('账号存储初始化失败。%s', DB_HINT)
        raise
    os.environ['COOKIE_FILE'] = str(app.config['COOKIE_FILE'])
    config.downloads_dir = str(app.config['DOWNLOADS_DIR'])
    api_service.downloads_path = Path(config.downloads_dir).resolve()
    api_service.downloads_path.mkdir(parents=True, exist_ok=True)
    api_service.downloader.download_dir = api_service.downloads_path
    return app

# 接口请求统计（服务端内存计数，进程重启后清零）
REQUEST_STATS = {
    'total': 0, 'errors': 0, 'total_ms': 0.0,
    'endpoints': {},            # path -> {name, count, total_ms, errors, last}
    'timeline': {},             # 分钟桶 -> 请求数（保留最近30分钟）
    'recent': [],               # 最近15条请求流水（新的在前）
}
START_TIME = time.time()

# 端点路径 -> 统计面板友好名称
PATH_NAMES = {
    '/song': '单曲解析',
    '/Song_V1': '单曲解析',
    '/search': '歌曲搜索',
    '/Search': '歌曲搜索',
    '/playlist': '歌单解析',
    '/Playlist': '歌单解析',
    '/album': '专辑解析',
    '/Album': '专辑解析',
    '/download': '音乐下载',
    '/Download': '音乐下载',
    '/artist': '歌手解析',
    '/Artist': '歌手解析',
    '/toplist': '榜单列表',
    '/Toplist': '榜单列表',
    '/health': '健康检查',
    '/api/info': 'API信息',
}

@app.before_request
def before_request():
    """请求前处理"""
    # 仅统计已命名的 API 调用，跳过页面、资源及预检请求。
    if request.path in PATH_NAMES and request.method != 'OPTIONS' and not (
            request.endpoint == 'download_music_api' and 'task_id' in request.form):
        g._stat_t0 = time.time()

    # 记录请求信息
    api_service.logger.info(
        f"{request.method} {request.path} - IP: {request.remote_addr} - "
        f"User-Agent: {request.headers.get('User-Agent', 'Unknown')}"
    )


@app.after_request
def after_request(response: Response) -> Response:
    """请求后处理 - 设置CORS头 + 服务端请求统计"""
    # 统计计数（含状态码/耗时/最近活动时间，在 after 中记以便拿到响应状态）
    t0 = getattr(g, '_stat_t0', None)
    if t0 is not None:
        elapsed_ms = (time.time() - t0) * 1000
        path = request.path
        if path not in ('/health', '/api/info'):
            try:
                usage.record_call()
            except sqlite3.Error:
                app.logger.error('无法保存音乐接口调用统计。%s', DB_HINT)
        ep = REQUEST_STATS['endpoints'].setdefault(path, {
            'name': PATH_NAMES.get(path, path), 'count': 0,
            'total_ms': 0.0, 'errors': 0, 'last': None
        })
        ep['count'] += 1
        ep['total_ms'] += elapsed_ms
        ep['last'] = time.strftime('%Y-%m-%d %H:%M:%S')
        if response.status_code >= 500:
            ep['errors'] += 1
            REQUEST_STATS['errors'] += 1
        REQUEST_STATS['total'] += 1
        REQUEST_STATS['total_ms'] += elapsed_ms

        # 分钟桶（保留最近30分钟）
        now_min = int(time.time() // 60)
        tl = REQUEST_STATS['timeline']
        tl[now_min] = tl.get(now_min, 0) + 1
        for k in [k for k in tl if k < now_min - 29]:
            del tl[k]

        # 最近请求流水（新的在前，最多15条）
        REQUEST_STATS['recent'].insert(0, {
            't': time.strftime('%H:%M:%S'),
            'method': request.method,
            'path': path,
            'name': ep['name'],
            'status': response.status_code,
            'ms': round(elapsed_ms, 1),
        })
        del REQUEST_STATS['recent'][15:]

    immutable = (
        request.endpoint == 'frontend_asset' and request.method in ('GET', 'HEAD')
        and response.status_code in (200, 206, 304)
        and re.search(r'-[A-Za-z0-9_-]{8,}\.[a-zA-Z0-9]+$', request.view_args['filename'])
    )
    if immutable:
        response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
    else:
        response.headers['CDN-Cache-Control'] = 'no-store'
        response.headers['Surrogate-Control'] = 'no-store'
        if request.blueprint == 'access':
            response.headers['Cache-Control'] = 'no-store'
            return response
        response.headers['Cache-Control'] = 'private, no-store'
        response.vary.update(['Cookie', 'Authorization', 'Origin', 'Referer'])

    response.headers['Access-Control-Allow-Origin'] = '*'
    response.headers['Access-Control-Allow-Headers'] = 'Content-Type,Authorization'
    response.headers['Access-Control-Allow-Methods'] = 'GET,POST,OPTIONS'
    response.headers['Access-Control-Max-Age'] = '3600'

    # 记录响应信息
    api_service.logger.info(f"响应状态: {response.status_code}")
    return response


@app.errorhandler(400)
def handle_bad_request(e):
    """处理400错误"""
    return APIResponse.error("请求参数错误", 400)


@app.errorhandler(404)
def handle_not_found(e):
    """处理404错误"""
    return APIResponse.error("请求的资源不存在", 404)


@app.errorhandler(sqlite3.Error)
def database_unavailable(error):
    reference = secrets.token_hex(8)
    app.logger.error('数据库访问失败 request_id=%s endpoint=%s error=%s path=%s。%s',
                     reference, request.endpoint, getattr(error, 'sqlite_errorname', type(error).__name__),
                     app.config['USAGE_DATABASE'], DB_HINT)
    page = request.endpoint == 'index' or (
        request.blueprint == 'access' and request.endpoint not in ('access.access_state', 'access.send_email_code')
    )
    if page and not request.is_json and request.accept_mimetypes.best != 'application/json':
        # The access blueprint's normal template context also queries SQLite.
        html = app.jinja_env.get_template('maintenance.html').render(request_id=reference)
        return html, 503, {'Retry-After': '30'}
    body, status = APIResponse.error('服务器内部错误，请稍后重试', 500, 'service_error')
    body['request_id'] = reference
    return body, status


@app.errorhandler(500)
def handle_internal_error(e):
    """处理500错误"""
    return service_failure(e, "服务器内部错误，请稍后重试")


@app.route('/')
def index() -> str:
    """Serve the Vite-built single-page application."""
    return send_from_directory(app.config['FRONTEND_DIST'], 'index.html')


@app.route('/assets/<path:filename>')
def frontend_asset(filename: str):
    """Serve fingerprinted frontend assets with long-lived cache headers."""
    return send_from_directory(
        Path(app.config['FRONTEND_DIST']) / 'assets',
        filename,
    )


@app.get('/live')
def liveness():
    return '', 204


@app.route('/health', methods=['GET'])
def health_check():
    """健康检查API"""
    try:
        # 检查 Cookie 状态：直接读 cookie.txt
        cookies = load_cookies()
        cookie_status = 'valid' if cookies else 'invalid'

        health_info = {
            'service': 'running',
            'timestamp': int(time.time()) if 'time' in sys.modules else None,
            'cookie_status': cookie_status,
            'cookie_count': len(cookies),
            'downloads_dir': str(api_service.downloads_path.absolute()),
            'version': '2.0.0'
        }

        return APIResponse.success(health_info, "API服务运行正常")
        
    except Exception as e:
        return service_failure(e, "健康检查失败，请稍后重试")


PUBLIC_LEVELS = ('standard', 'exhigh')


@app.route('/song', methods=['GET', 'POST'])
@app.route('/Song_V1', methods=['GET', 'POST'])
def get_song_info():
    """获取歌曲信息API"""
    try:
        # 获取请求参数
        data = api_service._safe_get_request_data()
        song_ids = data.get('ids') or data.get('id')
        url = data.get('url')
        # guard_access validates sessions once. Anonymous blog requests need no account lookup.
        user = g.get('account')
        can_use_high_quality = bool(user and user['email'])
        level = data.get('level', 'lossless' if can_use_high_quality else 'standard')
        info_type = data.get('type', 'url')
        if not can_use_high_quality and level not in PUBLIC_LEVELS:
            return login_required()
        
        # 参数验证
        if not song_ids and not url:
            return APIResponse.error("必须提供 'ids'、'id' 或 'url' 参数")
        
        # 提取音乐ID
        music_id = api_service._extract_music_id(song_ids or url)
        if not str(music_id).isdigit():
            return APIResponse.error(
                "单曲解析仅支持数字歌曲 ID 或网易云歌曲链接，请在搜索功能按歌名查找",
                400,
            )
        
        # 验证音质参数
        valid_levels = ['standard', 'exhigh', 'lossless', 'hires', 'sky', 'jyeffect', 'jymaster', 'vivid', 'dolby']
        if level not in valid_levels:
            return APIResponse.error(f"无效的音质参数，支持: {', '.join(valid_levels)}")
        
        # 验证类型参数
        valid_types = ['url', 'name', 'lyric', 'json']
        if info_type not in valid_types:
            return APIResponse.error(f"无效的类型参数，支持: {', '.join(valid_types)}")
        
        cookies = api_service._get_cookies()
        
        def resolve_audio():
            result = url_v1(music_id, level, cookies)
            # Never publish a higher tier if the upstream differs from the request.
            if not can_use_high_quality and result and result.get('data'):
                actual = result['data'][0].get('level')
                if actual and actual not in PUBLIC_LEVELS:
                    return None
            return result

        if info_type == 'url':
            result = resolve_audio()
            if result and result.get('data') and len(result['data']) > 0:
                song_data = result['data'][0]
                audio_url = song_data.get('url') or ''
                trial_info = song_data.get('freeTrialInfo')
                response_data = {
                    'id': song_data.get('id'),
                    'url': song_data.get('url'),
                    'level': song_data.get('level'),
                    'quality_name': api_service._get_quality_display_name(song_data.get('level', level)),
                    'size': song_data.get('size'),
                    'size_formatted': api_service._format_file_size(song_data.get('size', 0)),
                    'is_trial': bool(audio_url and trial_info),
                    'trial_duration': _trial_duration_seconds(trial_info) if audio_url else None,
                    'type': song_data.get('type'),
                    'bitrate': song_data.get('br')
                }
                return APIResponse.success(response_data, "获取歌曲URL成功")
            else:
                return APIResponse.error("获取音乐URL失败，可能是版权限制或音质不支持", 404)
        
        elif info_type == 'name':
            result = name_v1(music_id)
            return APIResponse.success(result, "获取歌曲信息成功")
        
        elif info_type == 'lyric':
            result = lyric_v1(music_id, cookies)
            return APIResponse.success(result, "获取歌词成功")
        
        elif info_type == 'json':
            # 获取完整的歌曲信息（用于前端解析）
            song_info = name_v1(music_id)
            url_info = resolve_audio()
            lyric_info = lyric_v1(music_id, cookies)
            
            if not song_info or 'songs' not in song_info or not song_info['songs']:
                return APIResponse.error("未找到歌曲信息", 404)
            
            song_data = song_info['songs'][0]
            
            # 构建前端期望的响应格式
            response_data = {
                'id': music_id,
                'name': song_data.get('name', ''),
                'ar_name': ', '.join(artist['name'] for artist in song_data.get('ar', [])),
                'al_name': song_data.get('al', {}).get('name', ''),
                'pic': song_data.get('al', {}).get('picUrl', ''),
                'level': level,
                'lyric': lyric_info.get('lrc', {}).get('lyric', '') if lyric_info else '',
                'tlyric': lyric_info.get('tlyric', {}).get('lyric', '') if lyric_info else '',
                'yrc': lyric_info.get('yrc', {}).get('lyric', '') if lyric_info else ''
            }
            
            # 添加URL和大小信息
            if url_info and url_info.get('data') and len(url_info['data']) > 0:
                url_data = url_info['data'][0]
                audio_url = url_data.get('url') or ''
                trial_info = url_data.get('freeTrialInfo')
                response_data.update({
                    'url': url_data.get('url', ''),
                    'size': api_service._format_file_size(url_data.get('size', 0)),
                    'level': url_data.get('level', level),
                    'type': url_data.get('type'),
                    'is_trial': bool(audio_url and trial_info),
                    'trial_duration': _trial_duration_seconds(trial_info) if audio_url else None,
                })
            else:
                response_data.update({
                    'url': '',
                    'size': '获取失败',
                    'level': level,
                    'type': None,
                    'is_trial': False,
                    'trial_duration': None,
                })
            
            return APIResponse.success(response_data, "获取歌曲信息成功")
            
    except APIException as e:
        return service_failure(e, "API调用失败，请稍后重试")
    except Exception as e:
        return service_failure(e, "服务器错误，请稍后重试")


def filter_track_durations(tracks, data):
    # Keep the original public response shape unless the workbench opts in.
    if data.get('with_duration') != '1':
        for track in tracks or []:
            track.pop('durationMs', None)


@app.post('/access/queue-durations')
def queue_durations():
    if not current_user():
        return APIResponse.error('请先登录', 401)
    data = request.get_json(silent=True)
    ids = data.get('ids') if isinstance(data, dict) else None
    if not isinstance(ids, list) or not 1 <= len(ids) <= 100 or any(
            type(sid) is not int or not 0 < sid <= 9007199254740991 for sid in ids):
        return APIResponse.error('歌曲 ID 列表无效')
    try:
        return APIResponse.success(api_service.netease_api.track_durations(
            list(dict.fromkeys(ids)), api_service._get_cookies()))
    except Exception as exc:
        return service_failure(exc, '暂时无法获取队列时长')


@app.route('/search', methods=['GET', 'POST'])
@app.route('/Search', methods=['GET', 'POST'])
def search_music_api():
    """搜索音乐API"""
    try:
        # 获取请求参数
        data = api_service._safe_get_request_data()
        keyword = data.get('keyword') or data.get('keywords') or data.get('q')
        limit = int(data.get('limit', 30))
        offset = int(data.get('offset', 0))
        search_type = data.get('type', '1')  # 1-歌曲, 10-专辑, 100-歌手, 1000-歌单
        
        # 参数验证
        validation_error = api_service._validate_request_params({'keyword': keyword})
        if validation_error:
            return validation_error
        
        # 限制搜索数量
        if limit > 100:
            limit = 100
        
        cookies = api_service._get_cookies()
        result = search_music(keyword, cookies, limit)
        filter_track_durations(result, data)
        
        # search_music返回的是歌曲列表，需要包装成前端期望的格式
        if result:
            for song in result:
                # 添加艺术家字符串（如果需要）
                if 'artists' in song:
                    song['artist_string'] = song['artists']
        
        return APIResponse.success(result, "搜索完成")
        
    except ValueError as e:
        return APIResponse.error("搜索数量和偏移量必须为整数")
    except Exception as e:
        return service_failure(e, "搜索失败，请稍后重试")


@app.route('/playlist', methods=['GET', 'POST'])
@app.route('/Playlist', methods=['GET', 'POST'])
def get_playlist():
    """获取歌单详情API"""
    try:
        # 获取请求参数
        data = api_service._safe_get_request_data()
        playlist_id = data.get('id')
        
        # 参数验证
        validation_error = api_service._validate_request_params({'playlist_id': playlist_id})
        if validation_error:
            return validation_error
        
        cookies = api_service._get_cookies()
        result = playlist_detail(playlist_id, cookies)
        filter_track_durations(result.get('tracks'), data)
        
        # 适配前端期望的响应格式
        response_data = {
            'status': 'success',
            'playlist': result
        }
        
        return APIResponse.success(response_data, "获取歌单详情成功")
        
    except Exception as e:
        return service_failure(e, "获取歌单失败，请稍后重试")


@app.route('/album', methods=['GET', 'POST'])
@app.route('/Album', methods=['GET', 'POST'])
def get_album():
    """获取专辑详情API"""
    try:
        # 获取请求参数
        data = api_service._safe_get_request_data()
        album_id = data.get('id')
        
        # 参数验证
        validation_error = api_service._validate_request_params({'album_id': album_id})
        if validation_error:
            return validation_error
        
        cookies = api_service._get_cookies()
        result = album_detail(album_id, cookies)
        filter_track_durations(result.get('songs'), data)
        
        # 适配前端期望的响应格式
        response_data = {
            'status': 200,
            'album': result
        }
        
        return APIResponse.success(response_data, "获取专辑详情成功")
        
    except Exception as e:
        return service_failure(e, "获取专辑失败，请稍后重试")


@app.route('/artist', methods=['GET', 'POST'])
@app.route('/Artist', methods=['GET', 'POST'])
def get_artist():
    """获取歌手热门歌曲API"""
    try:
        data = api_service._safe_get_request_data()
        artist_id = data.get('id')

        validation_error = api_service._validate_request_params({'artist_id': artist_id})
        if validation_error:
            return validation_error

        cookies = api_service._get_cookies()
        result = artist_songs(artist_id, cookies)
        filter_track_durations(result.get('tracks'), data)

        return APIResponse.success(result, "获取歌手信息成功")

    except Exception as e:
        return service_failure(e, "获取歌手信息失败，请稍后重试")


@app.route('/toplist', methods=['GET', 'POST'])
@app.route('/Toplist', methods=['GET', 'POST'])
def get_toplist_api():
    """获取官方榜单列表API"""
    try:
        cookies = api_service._get_cookies()
        result = toplist_detail(cookies)

        return APIResponse.success(result, "获取榜单成功")

    except Exception as e:
        return service_failure(e, "获取榜单失败，请稍后重试")


@app.route('/download', methods=['GET', 'POST'])
@app.route('/Download', methods=['GET', 'POST'])
def download_music_api():
    """下载音乐API"""
    temporary_download = None
    try:
        user = current_user()
        # SQLite may reuse numeric IDs after deletion. history_key identifies the account lifetime.
        owner = (user['id'], user['history_key'])
        if 'task_id' in request.form:
            from .download_tasks import retrieve
            return retrieve(owner, request.form['task_id'], request.form.get('action'), request.form.get('offset', '0'))

        # 获取请求参数
        data = api_service._safe_get_request_data()
        music_id = data.get('id')
        quality = data.get('quality', 'lossless')
        return_format = data.get('format', 'file')  # file 或 json
        # 可选：指定写入的元数据字段（逗号分隔：name/artist/album/cover/lyric/date）
        meta_fields_raw = data.get('meta_fields')
        meta_fields = [f.strip() for f in meta_fields_raw.split(',') if f.strip()] if meta_fields_raw else None
        
        # 参数验证
        validation_error = api_service._validate_request_params({'music_id': music_id})
        if validation_error:
            return validation_error
        
        # 验证音质参数
        valid_qualities = ['standard', 'exhigh', 'lossless', 'hires', 'sky', 'jyeffect', 'jymaster', 'vivid', 'dolby']
        if quality not in valid_qualities:
            return APIResponse.error(f"无效的音质参数，支持: {', '.join(valid_qualities)}")
        
        if return_format == 'task' and request.method == 'POST':
            from .download_tasks import submit
            return submit(owner, music_id, quality, meta_fields, api_service._extract_music_id, data.get('request_key'))

        # 验证返回格式
        if return_format not in ['file', 'json']:
            return APIResponse.error("返回格式只支持 'file' 或 'json'")
        
        music_id = api_service._extract_music_id(music_id)
        if not music_id:
            return APIResponse.error("请提供数字歌曲 ID 或网易云歌曲链接", 400)
        cookies = api_service._get_cookies()
        
        # 获取音乐基本信息
        song_info = name_v1(music_id)
        if not song_info or 'songs' not in song_info or not song_info['songs']:
            return APIResponse.error("未找到音乐信息", 404)
        
        # 获取音乐下载链接
        url_info = url_v1(music_id, quality, cookies)
        if not url_info or 'data' not in url_info or not url_info['data'] or not url_info['data'][0].get('url'):
            return APIResponse.error("无法获取音乐下载链接，可能是版权限制或音质不支持", 404)
        
        # 构建音乐信息
        song_data = song_info['songs'][0]
        url_data = url_info['data'][0]
        
        music_info = {
            'id': music_id,
            'name': song_data['name'],
            'artist_string': ', '.join(artist['name'] for artist in song_data['ar']),
            'album': song_data['al']['name'],
            'pic_url': song_data['al']['picUrl'],
            'file_type': url_data['type'],
            'file_size': url_data['size'],
            'duration': song_data.get('dt', 0),
            'download_url': url_data['url']
        }
        
        # 生成安全文件名
        safe_name = f"{music_info['name']} [{quality}]"
        safe_name = ''.join(c for c in safe_name if c not in r'<>:"/\|?*')
        filename = f"{safe_name}.{music_info['file_type']}"
        
        if return_format == 'file':
            temporary_download = tempfile.TemporaryDirectory(prefix='netease-download-')
            downloader = MusicDownloader(download_dir=temporary_download.name)
        else:
            downloader = api_service.downloader

        try:
            download_result = downloader.download_music_file(
                music_id, quality, meta_fields=meta_fields
            )

            if not download_result.success:
                return service_failure(download_result.error or DownloadException(), "下载失败，请稍后重试")

            if not download_result.file_path:
                return APIResponse.error("下载完成但未返回文件路径", 500)

            file_path = Path(download_result.file_path).resolve()
            api_service.logger.info(f"下载完成: {file_path.name}")

        except DownloadException as e:
            return service_failure(e, "下载失败，请稍后重试")

        # 根据返回格式返回结果
        if return_format == 'json':
            response_data = {
                'music_id': music_id,
                'name': music_info['name'],
                'artist': music_info['artist_string'],
                'album': music_info['album'],
                'quality': quality,
                'quality_name': api_service._get_quality_display_name(quality),
                'file_type': music_info['file_type'],
                'file_size': music_info['file_size'],
                'file_size_formatted': api_service._format_file_size(music_info['file_size']),
                'file_path': str(file_path.absolute()),
                'filename': filename,
                'duration': music_info['duration']
            }
            return APIResponse.success(response_data, "下载完成")
        else:
            # 返回文件下载
            if not file_path.is_file():
                return APIResponse.error("文件不存在", 404)
            
            try:
                response = send_file(
                    str(file_path),
                    as_attachment=True,
                    download_name=filename,
                    mimetype=f"audio/{music_info['file_type']}"
                )
                response.headers['X-Download-Message'] = 'Download completed successfully'
                response.headers['X-Download-Filename'] = quote(filename, safe='')
                if temporary_download is not None:
                    # Keep the response's close callback on the WSGI file iterator.
                    response.direct_passthrough = False
                    response.call_on_close(temporary_download.cleanup)
                    temporary_download = None
                return response
            except Exception as e:
                return service_failure(e, "文件发送失败，请稍后重试")
            
    except Exception as e:
        return service_failure(e, "下载异常，请稍后重试")
    finally:
        if temporary_download is not None:
            temporary_download.cleanup()


@app.get('/stats')
def request_stats():
    """查看当前服务进程启动以来的接口请求统计。"""
    try:
        eps = []
        for path, ep in REQUEST_STATS['endpoints'].items():
            eps.append({
                'path': path,
                'name': ep['name'],
                'count': ep['count'],
                'share': round(ep['count'] / REQUEST_STATS['total'], 4) if REQUEST_STATS['total'] else 0,
                'avg_ms': round(ep['total_ms'] / ep['count'], 1) if ep['count'] else 0,
                'errors': ep['errors'],
                'last': ep['last'],
            })
        eps.sort(key=lambda e: e['count'], reverse=True)

        elapsed = int(time.time() - START_TIME)
        days, rem = divmod(elapsed, 86400)
        hours, rem = divmod(rem, 3600)
        minutes = rem // 60

        # 最近30分钟请求分布（无请求的分钟补0）
        now_min = int(time.time() // 60)
        timeline = []
        for i in range(29, -1, -1):
            m = now_min - i
            t = time.localtime(m * 60)
            timeline.append({
                'm': time.strftime('%H:%M', t),
                'c': REQUEST_STATS['timeline'].get(m, 0)
            })

        total = REQUEST_STATS['total']
        data = {
            'total': total,
            'errors': REQUEST_STATS['errors'],
            'success_rate': round((total - REQUEST_STATS['errors']) / total * 100, 1) if total else 100.0,
            'avg_ms': round(REQUEST_STATS['total_ms'] / total, 1) if total else 0,
            'endpoint_count': len(eps),
            'max_count': eps[0]['count'] if eps else 0,
            'started_at': time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(START_TIME)),
            'uptime': (f"{days}天{hours}小时" if days else f"{hours}小时{minutes}分钟" if hours else f"{minutes}分钟"),
            'timeline': timeline,
            'recent': REQUEST_STATS['recent'],
            'endpoints': eps
        }
        return APIResponse.success(data, "统计获取成功")
    except Exception as e:
        return service_failure(e, "获取统计失败，请稍后重试")


@app.route('/api/info', methods=['GET'])
def api_info():
    """API信息接口"""
    try:
        info = {
            'name': '网易云音乐API服务',
            'version': '2.0.0',
            'description': '提供网易云音乐相关API服务',
            'endpoints': {
                '/health': 'GET - 健康检查',
                '/song': 'GET/POST - 获取歌曲信息',
                '/search': 'GET/POST - 搜索音乐',
                '/playlist': 'GET/POST - 获取歌单详情',
                '/album': 'GET/POST - 获取专辑详情',
                '/artist': 'GET/POST - 获取歌手热门歌曲',
                '/toplist': 'GET/POST - 获取官方榜单',
                '/download': 'GET/POST - 下载音乐',
                '/stats': 'GET - 查看服务启动以来的请求统计',
                '/api/info': 'GET - API信息'
            },
            'supported_qualities': [
                'standard', 'exhigh', 'lossless', 'hires',
                'sky', 'jyeffect', 'jymaster', 'vivid', 'dolby'
            ],
            'config': {
                'downloads_dir': str(api_service.downloads_path.absolute()),
                'max_file_size': f"{config.max_file_size // (1024*1024)}MB",
                'request_timeout': f"{config.request_timeout}s"
            }
        }
        
        return APIResponse.success(info, "API信息获取成功")
        
    except Exception as e:
        return service_failure(e, "获取API信息失败，请稍后重试")


def start_api_server():
    """启动API服务器"""
    try:
        print("\n" + "="*60)
        print("🚀 网易云音乐API服务启动中...")
        print("="*60)
        print(f"📡 服务地址: http://{config.host}:{config.port}")
        print(f"📁 下载目录: {api_service.downloads_path.absolute()}")
        print(f"📋 日志级别: {config.log_level}")
        print("\n📚 API端点:")
        print(f"  ├─ GET  /health        - 健康检查")
        print(f"  ├─ POST /song          - 获取歌曲信息")
        print(f"  ├─ POST /search        - 搜索音乐")
        print(f"  ├─ POST /playlist      - 获取歌单详情")
        print(f"  ├─ POST /album         - 获取专辑详情")
        print(f"  ├─ POST /download      - 下载音乐")
        print(f"  └─ GET  /api/info      - API信息")
        print("\n🎵 支持的音质:")
        print(f"  standard, exhigh, lossless, hires, sky, jyeffect, jymaster, vivid, dolby")
        print("="*60)
        print(f"⏰ 启动时间: {time.strftime('%Y-%m-%d %H:%M:%S')}")
        print("🌟 服务已就绪，等待请求...\n")
        
        # 启动Flask应用
        app.run(
            host=config.host,
            port=config.port,
            debug=config.debug,
            threaded=True
        )
        
    except KeyboardInterrupt:
        print("\n\n👋 服务已停止")
    except Exception as e:
        api_service.logger.error(f"启动服务失败: {e}")
        print(f"❌ 启动失败: {e}")
        sys.exit(1)


create_app()


if __name__ == '__main__':
    start_api_server()

