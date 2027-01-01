"""Local end-to-end release rehearsal. No GitHub credentials or writes."""
import base64
import functools
import re
import shutil
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
API = 'https://api.github.com/repos/minseok3773/koyuk'
BASE, HEAD, NEXT = 'a' * 40, 'b' * 40, 'c' * 40
CURRENT = (ROOT / 'edu.html').read_text(encoding='utf-8')
ROW = re.search(r'<tbody>(<tr .*?</tr>)', CURRENT).group(1)
TITLE = re.search(r'<a [^>]+>([^<]+)</a>', ROW).group(1)
NEW = '검토 전용 테스트 교육'
DRAFT = CURRENT.replace('<tbody>', '<tbody>' + ROW.replace(TITLE, NEW))
COUNT = CURRENT.count('<tr data-need=')


class Server(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class GitHub:
    def __init__(self):
        self.head = HEAD
        self.merged = False
        self.files = 1
        self.open = True
        self.new_base = False
        self.requests = []

    def read(self, route):
        path = route.request.url[len(API):]
        self.requests.append((route.request.method, path))
        pr = dict(number=8, title='교육 추가', changed_files=self.files, merged=self.merged,
                  state='closed' if self.merged else 'open', base={'ref': 'main'},
                  head={'sha': self.head, 'repo': {'full_name': 'minseok3773/koyuk'}})
        if path == '/pulls?state=open&base=main&per_page=100':
            data = [pr] if self.open and not self.merged else []
        elif path == '/pulls/8':
            data = pr
        elif path == '/compare/main...' + HEAD:
            data = dict(base_commit={'sha': BASE}, merge_base_commit={'sha': BASE},
                        files=[dict(filename='edu.html', status='modified', sha='draft-blob')])
        elif path.startswith('/contents/edu.html?ref='):
            ref = path.split('=')[-1]
            candidate = ref == HEAD or (ref == 'main' and self.new_base)
            content = (DRAFT if candidate else CURRENT).encode()
            data = dict(type='file', encoding='base64', size=len(content),
                        sha='draft-blob' if candidate else 'current-blob',
                        content=base64.b64encode(content).decode())
        else:
            raise AssertionError(path)
        route.fulfill(json=data, headers={'Access-Control-Allow-Origin': '*'})


def check(browser, server, directory):
    github = GitHub()
    context = browser.new_context(viewport={'width': 1360, 'height': 920})
    context.route(API + '/**', github.read)
    context.route('https://github.com/**', lambda route: route.fulfill(body='Approval page'))
    page = context.new_page()
    page.set_default_timeout(20000)
    expect.set_options(timeout=15000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    root = f'http://127.0.0.1:{server.server_port}/'
    page.goto(root + 'admin.html')
    get = page.locator
    frame = page.frame_locator('#preview')
    rows = frame.locator('tbody tr')
    expect(get('#badge')).to_have_text('검토 중')
    expect(rows).to_have_count(COUNT + 1)
    expect(get('#added')).to_have_text('1')
    expect(get('#changes')).to_contain_text(NEW)
    expect(get('#deploy')).to_be_disabled()
    page.set_viewport_size({'width': 375, 'height': 825})
    assert page.evaluate('document.body.scrollWidth <= innerWidth')
    page.set_viewport_size({'width': 1360, 'height': 920})

    # Input in the preview must never affect a real employee on the same origin.
    employee = context.new_page()
    employee.goto(root + 'edu.html')
    employee.fill('#myname', '기존 직원')
    employee.locator('td.chk input').first.check()
    original = employee.evaluate("localStorage.saehopeEduGuide2027")
    frame.locator('#myname').fill('미리보기')
    frame.locator('td.chk input').first.check()
    assert employee.evaluate("localStorage.saehopeEduGuide2027") == original
    expect(frame.locator('#filesave')).to_be_disabled()
    get('#current').click()
    expect(rows).to_have_count(COUNT)
    expect(frame.locator('#myname')).to_have_value('')
    get('#candidate').click()
    expect(rows).to_have_count(COUNT + 1)
    get('#mobile').click()
    assert get('#preview').bounding_box()['width'] <= 390
    get('#mobile').click()
    print('PASS isolated interactive preview, switching views and mobile width')

    for change in ['draft', 'main']:
        get('#reviewed').check()
        if change == 'draft':
            github.head = NEXT
        else:
            github.new_base = True
        get('#deploy').click()
        expect(get('#status')).to_contain_text('검토 이후')
        expect(get('#deploy')).to_be_disabled()
        expect(get('#confirm')).not_to_be_visible()
        github.head, github.new_base = HEAD, False
        get('#refresh').click()
        expect(get('#reviewed')).to_be_enabled()
    github.files = 2
    get('#refresh').click()
    expect(get('#status')).to_contain_text('하나만')
    expect(get('#deploy')).to_be_disabled()
    github.files = 1
    print('PASS stale draft, stale main and unrelated changes blocked')

    github.open = False
    get('#refresh').click()
    expect(get('#status')).to_contain_text('현재 직원용을 표시')
    before = github.requests.copy()
    for html, message in [
        (CURRENT.replace('>null</script>', '>{"name":"개인","items":{}}</script>'), '개인 기록'),
        (CURRENT.replace(TITLE, NEW), '기존 체크'),
        (DRAFT.replace(NEW, TITLE), '중복'),
        (DRAFT.replace('saehopeEduGuide2027', 'different'), '저장 키'),
        (DRAFT, NEW),
    ]:
        get('#file').set_input_files(dict(name='edu.html', mimeType='text/html', buffer=html.encode()))
        expect(get('#changes')).to_contain_text(message)
        expect(get('#deploy')).to_be_disabled()
    assert github.requests == before
    print('PASS personal records, renames, duplicates, changed storage key and local-only draft')

    github.open = True
    get('#refresh').click()
    get('#reviewed').check()
    get('#deploy').click()
    expect(get('#confirm')).to_be_visible()
    expect(get('#confirmVersion')).to_contain_text(HEAD[:8])
    with page.expect_popup() as opened:
        get('#approve').click()
    popup = opened.value
    popup.wait_for_load_state()
    assert urlsplit(popup.url).hostname == 'github.com'
    assert urlsplit(popup.url).path == '/minseok3773/koyuk/pull/8'
    popup.close()
    github.merged = True
    get('#refresh').click()
    expect(get('#badge')).to_have_text('반영 확인 중')
    (directory / 'edu.html').write_text(DRAFT, encoding='utf-8')
    get('#refresh').click()
    expect(get('#badge')).to_have_text('배포 완료')
    employee.reload()
    expect(employee.locator('tbody tr')).to_have_count(COUNT + 1)
    expect(employee.locator('td.chk input').first).not_to_be_checked()
    expect(employee.locator('td.chk input').nth(4)).to_be_checked()
    assert employee.evaluate('localStorage.saehopeEduGuide2027') == original
    assert all(method == 'GET' for method, path in github.requests)
    assert not errors, errors
    print('PASS GitHub handoff, pending vs live version and employee check preservation')
    context.close()


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as playwright:
        directory = Path(tmp)
        for file in ['admin.html', 'edu.html', 'edu-sw.js', 'edu.webmanifest']:
            shutil.copyfile(ROOT / file, directory / file)
        shutil.copytree(ROOT / 'icons', directory / 'icons')
        shutil.copytree(ROOT / 'tools/edu-admin', directory / 'tools/edu-admin')
        handler = functools.partial(Server, directory=tmp)
        with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            browser = playwright.chromium.launch(executable_path=shutil.which('chromium'))
            try:
                check(browser, server, directory)
            finally:
                browser.close()
                server.shutdown()
