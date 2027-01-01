(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const repo = 'minseok3773/koyuk';
  const github = 'https://github.com/' + repo;
  const maxBytes = 1000000; // Contents API returns base64 up to 1 MB.
  const state = { current: '', candidate: '', review: null, pending: null, busy: false };
  const labels = { added: '추가', changed: '수정', removed: '삭제 또는 이름 변경' };

  // Only public reads. Authentication and the actual merge stay on github.com.
  async function api(path) {
    const response = await fetch('https://api.github.com/repos/' + repo + path, {
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(18000)
    });
    if ([403, 429].includes(response.status)) {
      throw Error('GitHub 조회가 제한되었습니다. 잠시 후 다시 확인해 주세요.');
    }
    if (!response.ok) throw Error('GitHub에서 수정본을 확인하지 못했습니다. (' + response.status + ')');
    return response.json();
  }

  async function source(ref) {
    const file = await api('/contents/edu.html?ref=' + ref);
    if (file.type !== 'file' || file.encoding !== 'base64' || file.size > maxBytes || !file.sha) {
      throw Error('1MB 이내의 edu.html 원본을 확인해 주세요.');
    }
    const bytes = Uint8Array.from(atob(file.content), c => c.charCodeAt(0));
    return { sha: file.sha, html: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  }

  async function published() {
    const response = await fetch('./edu.html', { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw Error('현재 직원용 수강처를 불러오지 못했습니다.');
    return response.text();
  }

  function validPull(pr) {
    return pr.state === 'open' && pr.base.ref === 'main' && pr.head.repo?.full_name === repo &&
      /^[a-f0-9]{40}$/.test(pr.head.sha) && Number.isSafeInteger(pr.number);
  }

  async function pull(number) {
    const pr = await api('/pulls/' + number);
    if (!validPull(pr) || pr.number !== number) throw Error('열린 수정본이 아닙니다. 다시 확인을 눌러 주세요.');
    if (pr.changed_files !== 1) throw Error('수강처 배포는 edu.html 하나만 포함해야 합니다. 다른 변경은 분리해 주세요.');
    if (pr.mergeable === false) throw Error('직원용과 충돌합니다. 수정본을 최신 main과 맞춘 다음 검토해 주세요.');
    return pr;
  }

  async function reviewPull(number) {
    const pr = await pull(number);
    // Compare immutable revisions. A branch behind main is safe only if the
    // employee file at its common ancestor is still identical to today's file.
    const head = pr.head.sha;
    const diff = await api('/compare/main...' + head);
    const file = diff.files?.[0];
    if (diff.files?.length !== 1 || file.filename !== 'edu.html' || file.status !== 'modified') {
      throw Error('edu.html만 수정한 변경 요청을 선택해 주세요.');
    }
    const base = diff.base_commit.sha, ancestor = diff.merge_base_commit.sha;
    const [current, candidate, old] = await Promise.all([
      source(base), source(head), base !== ancestor ? source(ancestor) : null
    ]);
    if (old && old.sha !== current.sha) throw Error('수정 작업 중 직원용이 변경됐습니다. 최신 main을 수정본에 반영해 주세요.');
    if (file.sha !== candidate.sha) throw Error('변경 내역과 수정본이 다릅니다. 다시 확인해 주세요.');
    if (state.current !== current.html) {
      throw Error('현재 화면과 GitHub의 직원용이 다릅니다. 배포가 끝난 뒤 다시 확인해 주세요.');
    }
    present(candidate.html, { number, head, base: current.sha, draft: pr.draft });
  }

  function status(message, error = false) {
    $('status').textContent = message;
    $('status').classList.toggle('error', error);
  }

  function controls() {
    const { busy, review, current, candidate } = state;
    $('refresh').disabled = busy;
    $('pulls').disabled = busy || !current || $('pulls').options.length < 2;
    $('openFile').disabled = busy || !current;
    $('current').disabled = busy || !current;
    $('candidate').disabled = busy || !candidate;
    $('reviewed').disabled = busy || !review;
    $('deploy').disabled = busy || !review || !$('reviewed').checked;
  }

  function view(isCandidate) {
    $('current').setAttribute('aria-pressed', String(!isCandidate));
    $('candidate').setAttribute('aria-pressed', String(isCandidate));
    EduPreview.show($('preview'), isCandidate ? state.candidate : state.current);
  }

  function note(text, type = '') {
    const p = document.createElement('p');
    p.className = type;
    p.textContent = text;
    $('changes').append(p);
  }

  function reset() {
    state.candidate = '';
    state.review = null;
    $('reviewed').checked = false;
    $('sourceLink').hidden = $('counts').hidden = true;
    $('badge').className = '';
    $('badge').textContent = '대기 중';
    $('version').textContent = '';
    $('changes').replaceChildren();
    $('hint').textContent = '수정본을 선택하고 검토하면 배포할 수 있습니다.';
    $('confirm').close();
    $('approve').removeAttribute('href');
    if (state.current && $('candidate').getAttribute('aria-pressed') === 'true') view(false);
  }

  function present(html, pr) {
    const result = EduCompare.inspect(state.current, html);
    if (html === state.current) result.errors.push('직원용과 동일한 파일입니다.');
    if (pr) {
      $('sourceLink').href = github + '/pull/' + pr.number + '/files';
      $('sourceLink').hidden = false;
    }
    const ok = !result.errors.length;
    $('badge').textContent = !ok ? '검토 필요' : pr ? '검토 중' : '내 파일';
    $('badge').classList.toggle('error', !ok);
    $('version').textContent = (pr ? '#' + pr.number + ' · ' + pr.head.slice(0, 8) : '이 기기에서만 확인') +
      ' · 교육 ' + result.before + '개 → ' + result.after + '개';
    $('counts').hidden = false;
    for (const [key, title] of Object.entries(labels)) {
      $(key).textContent = result[key].length;
      if (!result[key].length) continue;
      const list = document.createElement('ul');
      note(title);
      for (const name of result[key]) {
        const item = document.createElement('li');
        item.textContent = name;
        list.append(item);
      }
      $('changes').append(list);
    }
    if (result.codeChanged) note('교육 목록 밖의 코드나 화면도 바뀌었습니다. 저장 방식에 영향이 없는지 확인하세요.', 'warning');
    for (const text of result.warnings) note(text, 'warning');
    for (const text of result.errors) note(text, 'error');
    if (!ok) {
      $('hint').textContent = '문제를 수정하고 다시 검토해 주세요.';
      status('수정본 검사를 통과하지 못해 현재 직원용만 표시합니다.', true);
      return;
    }
    state.candidate = html;
    state.review = pr;
    view(true);
    if (pr?.draft) note('GitHub의 초안입니다. 최종 승인 전에 Ready for review를 누르세요.', 'warning');
    $('hint').textContent = pr ? 'GitHub에서 병합 권한이 있는 관리자가 최종 승인하면 직원에게 반영됩니다.' :
      '개인 파일은 직접 배포할 수 없습니다. 원본 코드를 GitHub 변경 요청으로 올려 주세요.';
    status(pr ? '아직 직원용에 반영되지 않은 수정본입니다. 현재 직원용과 비교해 보세요.' :
      '파일은 이 기기에서만 미리 봅니다. GitHub에는 전송하지 않습니다.');
  }

  async function run(action) {
    if (state.busy) return;
    state.busy = true;
    controls();
    try {
      await action();
    } catch (error) {
      reset();
      $('badge').textContent = '확인 필요';
      $('badge').className = 'error';
      const message = error instanceof TypeError || error.name === 'TimeoutError'
        ? '연결 상태를 확인하고 다시 시도해 주세요.' : error.message;
      status(message, true);
      note('다시 확인을 누르고 수정본을 검토해 주세요.');
    } finally {
      state.busy = false;
      controls();
    }
  }

  function selectPr(number) {
    reset();
    if (!number) {
      status('현재 직원용을 보고 있습니다. 검토할 수정본을 선택해 주세요.');
      return;
    }
    status('수정본과 기존 교육 기록의 연결을 확인하고 있습니다.');
    return reviewPull(number);
  }

  async function refresh() {
    const selected = Number($('pulls').value);
    state.current = '';
    reset();
    $('preview').removeAttribute('srcdoc');
    $('pulls').replaceChildren(new Option('수정본을 선택하세요', ''));
    status('직원용과 GitHub 수정본을 확인하고 있습니다.');
    state.current = await published();
    view(false);
    const list = (await api('/pulls?state=open&base=main&per_page=100')).filter(validPull);
    for (const pr of list) $('pulls').add(new Option('#' + pr.number + '  ' + pr.title, pr.number));
    if (state.pending) {
      const {number, head, html} = state.pending;
      const latest = await api('/pulls/' + number);
      if (latest.merged && latest.head.sha === head) {
        const ready = state.current === html;
        $('badge').textContent = ready ? '배포 완료' : '반영 확인 중';
        status(ready ? '#' + number + ' 수정본이 직원용 수강처에 반영되었습니다.' :
          'GitHub 병합이 완료됐지만 직원용과 검토본이 아직 다릅니다. 잠시 후 다시 확인하세요.');
        note('직원용 웹페이지나 설치 앱에서 새로고침하여 확인하세요.');
        if (ready) state.pending = null;
        return;
      }
      state.pending = null;
    }
    if (!list.length) {
      $('pulls').options[0].textContent = '검토할 수정본이 없습니다';
      status('현재 직원용을 표시합니다. 새 수정본을 등록하려면 사용 방법을 확인하세요.');
      note('수정본이 올라오면 이곳에 추가·수정·삭제된 교육이 표시됩니다.');
      return;
    }
    const choice = list.find(pr => pr.number === selected) || (!selected && list.length === 1 && list[0]);
    if (choice) {
      $('pulls').value = String(choice.number);
      await selectPr(choice.number);
    } else status('검토할 GitHub 변경 요청을 선택하세요. edu.html만 수정한 요청을 지원합니다.');
  }

  async function prepareApproval() {
    const review = state.review;
    if (!review || !$('reviewed').checked) return;
    status('검토 이후 변경된 내용이 있는지 확인하고 있습니다.');
    const [pr, latest] = await Promise.all([pull(review.number), source('main')]);
    if (pr.head.sha !== review.head || latest.sha !== review.base) {
      throw Error('검토 이후 수정본 또는 직원용이 바뀌었습니다. 다시 확인하고 검토해 주세요.');
    }
    $('confirmVersion').textContent = '변경 요청 #' + review.number + ' · 마지막 커밋 ' + review.head.slice(0, 8);
    $('approve').href = github + '/pull/' + review.number + '#partial-pull-merging';
    $('confirm').showModal();
    status('검토한 버전이 일치합니다. GitHub에서 최종 승인하기 전에는 반영되지 않습니다.');
  }

  $('refresh').onclick = () => run(refresh);
  $('pulls').onchange = () => run(() => selectPr(Number($('pulls').value)));
  $('openFile').onclick = () => $('file').click();
  $('file').onchange = () => run(async () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (!file) return;
    $('pulls').value = '';
    reset();
    if (file.size > maxBytes) throw Error('1MB 이내의 수강처 HTML 파일을 선택하세요.');
    present(await file.text(), null);
  });
  $('current').onclick = () => view(false);
  $('candidate').onclick = () => view(true);
  $('mobile').onclick = () => {
    const mobile = $('preview').classList.toggle('phone');
    $('mobile').setAttribute('aria-pressed', String(mobile));
    $('mobile').textContent = mobile ? 'PC' : '휴대폰';
  };
  function expand() {
    const full = document.body.classList.toggle('expanded');
    $('expand').setAttribute('aria-pressed', String(full));
    $('expand').textContent = full ? '작게 보기' : '크게 보기';
  }
  $('expand').onclick = expand;
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.body.classList.contains('expanded')) expand();
  });
  $('help').onclick = () => $('guide').showModal();
  for (const button of document.querySelectorAll('.close')) button.onclick = () => button.closest('dialog').close();
  $('reviewed').onchange = controls;
  $('deploy').onclick = () => run(prepareApproval);
  $('approve').onclick = () => {
    state.pending = { ...state.review, html: state.candidate };
    $('confirm').close();
    $('reviewed').checked = false;
    controls();
    status('GitHub 승인 후 다시 확인을 눌러 직원용에 반영됐는지 확인하세요.');
  };
  run(refresh);
})();
