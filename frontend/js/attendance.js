/**
 * Attendance page: history, today's check-in, client IP, teacher network admin.
 */
(function () {
  'use strict';

  if (!window.VtcUI.requireAuth()) return;

  const UI = window.VtcUI;
  const N = window.VtcNormalize;

  const todayEl = document.getElementById('today-date');
  const todayStatusEl = document.getElementById('today-status');
  const checkinBtn = document.getElementById('checkin-btn');
  const checkinCourse = document.getElementById('checkin-course');
  const checkinFeedbackEl = document.getElementById('checkin-feedback');
  const tbody = document.getElementById('attendance-body');
  const statusEl = document.getElementById('attendance-status');
  const clientIpEl = document.getElementById('client-ip');
  const enforcementFlag = document.getElementById('enforcement-flag');
  const networkPanel = document.getElementById('network-panel');
  const networkList = document.getElementById('network-list');
  const networkForm = document.getElementById('network-add-form');
  const networkFeedback = document.getElementById('network-feedback');

  const statPresent = document.getElementById('stat-present');
  const statLate = document.getElementById('stat-late');
  const statAbsent = document.getElementById('stat-absent');
  const statTotal = document.getElementById('stat-total');

  const state = {
    records: [],
    courses: [],
    user: null,
    today: null,
    networks: []
  };

  function isTeacher() {
    return state.user && state.user.role === 'teacher';
  }

  function courseLabel(courseId) {
    if (courseId === undefined || courseId === null || courseId === '') return '';
    const course = state.courses.find(function (item) {
      return String(item.id) === String(courseId);
    });
    if (!course) return '';
    return course.code || course.name || '';
  }

  function fillCourseSelect() {
    if (!checkinCourse) return;
    const current = checkinCourse.value;
    const placeholder = isTeacher()
      ? '<option value="">No specific course</option>'
      : '<option value="">Select enrolled course</option>';
    const options = [placeholder].concat(
      state.courses.map(function (course) {
        return '<option value="' + UI.escapeHtml(String(course.id)) + '">' +
          UI.escapeHtml(course.code || course.name) + '</option>';
      })
    );
    checkinCourse.innerHTML = options.join('');
    if (current) checkinCourse.value = current;
  }

  function loadClientIp() {
    return window.Api.getClientIp().then(function (info) {
      if (clientIpEl) {
        clientIpEl.textContent = (info && (info.client_ip || info.recorded_ip)) || 'unknown';
      }
      if (info && info.today) {
        state.today = info.today;
        if (todayEl) todayEl.textContent = info.today;
      }
      if (enforcementFlag) {
        enforcementFlag.textContent = info && info.enforcement_active
          ? ' · school IP gate is on'
          : ' · school IP gate is off (no enabled networks)';
      }
    }).catch(function () {
      if (clientIpEl) clientIpEl.textContent = 'unavailable';
    });
  }

  function loadNetworks() {
    if (!isTeacher() || !networkPanel) return Promise.resolve();
    networkPanel.hidden = false;
    return window.Api.getSchoolNetworks().then(function (data) {
      state.networks = (data && data.items) || [];
      renderNetworks();
    }).catch(function (err) {
      if (networkList) {
        networkList.innerHTML = '<p class="cell-muted">' +
          UI.escapeHtml((err && err.message) || 'Could not load school networks.') + '</p>';
      }
    });
  }

  function renderNetworks() {
    if (!networkList) return;
    if (!state.networks.length) {
      networkList.innerHTML = '<p class="cell-muted">No school networks yet. Add a CIDR to turn the gate on.</p>';
      return;
    }
    networkList.innerHTML = state.networks.map(function (row) {
      const unverified = /unverified/i.test(row.label || '');
      return (
        '<div class="network-row" data-network-id="' + UI.escapeHtml(String(row.id)) + '">' +
          '<code>' + UI.escapeHtml(row.cidr) + '</code>' +
          '<span>' + UI.escapeHtml(row.label || '') +
            (unverified ? ' <span class="badge badge-warning">unverified example</span>' : '') +
          '</span>' +
          '<span class="badge ' + (row.enabled ? 'badge-success' : 'badge-muted') + '">' +
            (row.enabled ? 'enabled' : 'disabled') +
          '</span>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-toggle-network="' +
            UI.escapeHtml(String(row.id)) + '" data-enabled="' + (row.enabled ? '1' : '0') + '">' +
            (row.enabled ? 'Disable' : 'Enable') +
          '</button>' +
        '</div>'
      );
    }).join('');
  }

  function load() {
    UI.setState(statusEl, 'loading', 'Loading attendance records…');
    return Promise.all([
      window.Api.me().catch(function () { return null; }),
      window.Api.getAttendance(),
      window.Api.getCourses().catch(function () { return []; }),
      loadClientIp()
    ])
      .then(function (results) {
        state.user = results[0];
        if (!state.today) state.today = N.todayISO();
        if (todayEl && !todayEl.textContent) todayEl.textContent = state.today;
        state.records = N.asList(results[1])
          .map(N.normalizeAttendance)
          .sort(function (a, b) { return b.date.localeCompare(a.date); });
        state.courses = N.asList(results[2]).map(N.normalizeCourse);
        fillCourseSelect();
        updateStats();
        renderToday();
        render();
        UI.setState(
          statusEl,
          state.records.length ? null : 'empty',
          'No attendance records yet. Use "Check in" above to record today.'
        );
        return loadNetworks();
      })
      .catch(function (err) {
        if (err && err.status === 401) return;
        UI.setState(statusEl, 'error', (err && err.message) || 'Could not load your attendance records.', load);
      });
  }

  function updateStats() {
    const counts = { present: 0, late: 0, absent: 0 };
    state.records.forEach(function (record) {
      if (counts[record.status] !== undefined) counts[record.status] += 1;
    });
    statPresent.textContent = String(counts.present);
    statLate.textContent = String(counts.late);
    statAbsent.textContent = String(counts.absent);
    statTotal.textContent = String(state.records.length);
  }

  function renderToday() {
    const today = state.today || N.todayISO();
    const record = state.records.find(function (item) { return item.date === today; });
    if (!record) {
      todayStatusEl.className = 'badge badge-muted';
      todayStatusEl.textContent = 'Not checked in';
      return;
    }
    const meta = N.attendanceStatus(record.status);
    todayStatusEl.className = 'badge ' + meta.cls;
    todayStatusEl.textContent = 'Today: ' + meta.label;
  }

  function render() {
    if (!state.records.length) {
      tbody.innerHTML = '';
      return;
    }

    tbody.innerHTML = state.records.map(function (record) {
      const meta = N.attendanceStatus(record.status);
      const course = courseLabel(record.courseId) || '—';
      return (
        '<tr>' +
          '<td>' + UI.escapeHtml(N.formatDate(record.date)) + '</td>' +
          '<td>' + UI.escapeHtml(course) + '</td>' +
          '<td><span class="badge ' + meta.cls + '">' + UI.escapeHtml(meta.label) + '</span></td>' +
        '</tr>'
      );
    }).join('');
  }

  function clearCheckinFeedback() {
    if (!checkinFeedbackEl) return;
    checkinFeedbackEl.hidden = true;
    checkinFeedbackEl.textContent = '';
    checkinFeedbackEl.classList.remove('is-error');
  }

  function showCheckinFeedback(message, isError) {
    if (!checkinFeedbackEl) return;
    const text = message || '';
    checkinFeedbackEl.textContent = text;
    checkinFeedbackEl.hidden = !text;
    if (isError) checkinFeedbackEl.classList.add('is-error');
    else checkinFeedbackEl.classList.remove('is-error');
  }

  function setCheckinBusy(busy) {
    if (!checkinBtn) return;
    if (busy) {
      checkinBtn.dataset.label = checkinBtn.textContent;
      checkinBtn.textContent = 'Checking in…';
      checkinBtn.disabled = true;
    } else {
      checkinBtn.textContent = checkinBtn.dataset.label || 'Check in (present)';
      checkinBtn.disabled = false;
    }
  }

  if (checkinBtn) {
    checkinBtn.addEventListener('click', function () {
      if (!isTeacher() && (!checkinCourse || !checkinCourse.value)) {
        showCheckinFeedback('Select a course you are enrolled in.', true);
        return;
      }
      setCheckinBusy(true);
      clearCheckinFeedback();
      window.Api.checkin('present', checkinCourse && checkinCourse.value)
        .then(function () {
          UI.toast('Checked in — today is recorded as present.');
          return load();
        })
        .catch(function (err) {
          if (err && err.status === 401) return;
          const message = (err && err.message) || 'Check-in failed. Please try again.';
          showCheckinFeedback(message, true);
          UI.toast(message, 'error');
        })
        .finally(function () {
          setCheckinBusy(false);
        });
    });
  }

  if (networkList) {
    networkList.addEventListener('click', function (event) {
      const btn = event.target.closest('[data-toggle-network]');
      if (!btn) return;
      const id = btn.getAttribute('data-toggle-network');
      const enabled = btn.getAttribute('data-enabled') === '1';
      window.Api.updateSchoolNetwork(id, { enabled: !enabled })
        .then(function () {
          UI.toast(enabled ? 'Network disabled.' : 'Network enabled.');
          return loadNetworks().then(loadClientIp);
        })
        .catch(function (err) {
          UI.toast((err && err.message) || 'Could not update network.', 'error');
        });
    });
  }

  if (networkForm) {
    networkForm.addEventListener('submit', function (event) {
      event.preventDefault();
      const cidr = document.getElementById('network-cidr').value.trim();
      const label = document.getElementById('network-label').value.trim();
      if (!cidr) return;
      window.Api.addSchoolNetwork({ cidr: cidr, label: label || null })
        .then(function () {
          networkForm.reset();
          if (networkFeedback) {
            networkFeedback.hidden = true;
            networkFeedback.textContent = '';
          }
          UI.toast('School network added.');
          return loadNetworks().then(loadClientIp);
        })
        .catch(function (err) {
          const message = (err && err.message) || 'Could not add network.';
          if (networkFeedback) {
            networkFeedback.textContent = message;
            networkFeedback.hidden = false;
            networkFeedback.classList.add('is-error');
          }
          UI.toast(message, 'error');
        });
    });
  }

  UI.initNavbar();
  load();
})();
