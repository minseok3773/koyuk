// edu.html의 nameKey와 같은 등록 교육명으로 진행 기록의 연결을 검사한다.
window.EduCompare = (() => {
  function safeLink(link) {
    const href = link.getAttribute('href')?.trim();
    if (!href) return false;
    try {
      const url = new URL(href, 'https://minseok3773.github.io/koyuk/');
      return url.protocol === 'https:' && !url.username && !url.password &&
        (!link.closest('tbody') || /^https:\/\//i.test(href));
    } catch {
      return false;
    }
  }

  function read(html, label, errors) {
    // template의 내용은 문서에 붙이지 않는다. 초안의 스크립트와 리소스가 실행되지 않는다.
    const template = document.createElement('template');
    template.innerHTML = html;
    const doc = template.content;
    const fail = message => errors.push(label + ' · ' + message);
    const root = doc.querySelector('main#staff-education');
    const rows = Array.from(root?.querySelectorAll('tbody tr') || []);
    const courses = new Map();
    const saved = doc.querySelectorAll('#saved-checks');
    if (saved.length !== 1 || !saved[0].matches('script[type="application/json"]') ||
        saved[0].textContent.trim() !== 'null' || root?.querySelector('#myname')?.value ||
        doc.querySelector('td.chk input, td.chk .d')) {
      fail('개인 기록이 없는 원본 수강처 파일을 사용해 주세요.');
    }
    const keys = Array.from(doc.querySelectorAll('script:not([type])'))
      .flatMap(s => Array.from(s.textContent.matchAll(/\b(?:var|let|const)\s+KEY\s*=\s*['"]([^'"]+)['"]/g), m => m[1]));
    if (keys.length !== 1 || keys[0] !== 'saehopeEduGuide2027') {
      fail('기존 진행 기록의 저장 키를 확인할 수 없습니다.');
    }
    if (doc.querySelector('base,meta[http-equiv="refresh" i]') ||
        Array.from(doc.querySelectorAll('[href], a')).some(link => !safeLink(link))) {
      fail('수강처 링크를 확인해 주세요. 강좌와 사이트 주소는 https://로 시작해야 합니다.');
    }
    if (!rows.length || doc.querySelectorAll('#staff-education').length !== 1 ||
        root.querySelectorAll('table > tbody').length !== 1 ||
        ['myname', 'prog', 'q', 'site', 'category', 'need', 'todo', 'count', 'filesave'].some(id => !root.querySelector('#' + id))) {
      fail('수강처의 교육 목록이나 진행 체크 화면이 올바르지 않습니다.');
    }
    rows.forEach((row, i) => {
      const cells = row.cells;
      const name = cells[0]?.querySelector('a,.tbd-name')?.textContent.trim();
      if (cells.length !== 4 || !cells[2].querySelector('a,.tbd-site')?.textContent.trim() ||
          !cells[3].matches('td.chk')) {
        fail((i + 1) + '번째 교육의 수강처 또는 체크 칸이 올바르지 않습니다.');
      }
      if (!name || name in Object.prototype) fail((i + 1) + '번째 등록 교육명을 확인해 주세요.');
      else if (courses.has(name)) fail('등록 교육명이 중복됩니다. ' + name);
      else courses.set(name, row.outerHTML);
    });
    return { count: rows.length, courses };
  }

  function inspect(currentHtml, candidateHtml) {
    const errors = [], warnings = [];
    const current = read(currentHtml, '배포본', errors);
    const candidate = read(candidateHtml, '검토본', errors);
    const oldNames = [...current.courses.keys()], newNames = [...candidate.courses.keys()];
    const added = newNames.filter(name => !current.courses.has(name));
    const removed = oldNames.filter(name => !candidate.courses.has(name));
    const common = newNames.filter(name => current.courses.has(name));
    const changed = common.filter(name => current.courses.get(name) !== candidate.courses.get(name));
    if (removed.length) errors.push('등록 교육명을 바꾸거나 삭제하면 기존 체크가 보이지 않습니다. 기존 이름을 유지해 주세요.');
    if (oldNames.filter(name => candidate.courses.has(name)).some((name, i) => name !== common[i])) {
      warnings.push('기존 교육의 표시 순서가 바뀌었습니다.');
    }
    const outsideRows = html => html.replace(/(<tbody\b[^>]*>)[\s\S]*?(?=<\/tbody>)/i, '$1');
    const codeChanged = outsideRows(currentHtml) !== outsideRows(candidateHtml);
    return { before: current.count, after: candidate.count, added, removed, changed, warnings, errors, codeChanged };
  }

  return { inspect };
})();
