'use strict';
/** Tien ich nho cho giao dien. */

// Them dong bao gia / dong hang
document.addEventListener('click', (e) => {
  const addBtn = e.target.closest('[data-add-row]');
  if (addBtn) {
    e.preventDefault();
    const target = document.querySelector(addBtn.dataset.addRow);
    if (!target) return;
    const tpl = target.querySelector('template');
    if (tpl) {
      const node = tpl.content.cloneNode(true);
      target.appendChild(node);
    }
  }

  const removeBtn = e.target.closest('[data-remove-row]');
  if (removeBtn) {
    e.preventDefault();
    const row = removeBtn.closest('[data-row]');
    const container = row && row.parentElement;
    if (row && container && container.querySelectorAll('[data-row]').length > 1) {
      row.remove();
    }
  }
});

// Tinh tam tong bao gia khi nhap (chi de hien thi; backend tinh lai)
function recalcQuote() {
  const rows = document.querySelectorAll('[data-quote-row]');
  let total = 0;
  rows.forEach((row) => {
    const qty = parseFloat(String(row.querySelector('[name="line_qty"]').value || '0').replace(',', '.')) || 0;
    const priceRaw = String(row.querySelector('[name="line_unit_price"]').value || '').replace(/[.,\sd]/g, '');
    const price = parseInt(priceRaw, 10) || 0;
    const amount = Math.round((qty * price));
    total += amount;
    const cell = row.querySelector('[data-line-amount]');
    if (cell) cell.textContent = amount.toLocaleString('vi-VN') + ' d';
  });
  const out = document.getElementById('quote-total');
  if (out) out.textContent = total.toLocaleString('vi-VN') + ' d';
}

document.addEventListener('input', (e) => {
  if (e.target.matches('[name="line_qty"], [name="line_unit_price"]')) recalcQuote();
});
document.addEventListener('DOMContentLoaded', recalcQuote);

// Xac nhan truoc thao tac huy
document.addEventListener('submit', (e) => {
  const form = e.target;
  if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) {
    e.preventDefault();
  }
});

// Hieu ung giao dien trang chu van tai (scroll reveal, dem so, navbar blur)
document.addEventListener('DOMContentLoaded', () => {
  const pubNav = document.querySelector('.pub-nav');
  if (pubNav) {
    const onScroll = () => {
      pubNav.classList.toggle('is-scrolled', window.scrollY > 12);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reveals = document.querySelectorAll('[data-reveal]');
  if (reveals.length) {
    if (reduced || !('IntersectionObserver' in window)) {
      reveals.forEach((el) => el.classList.add('is-visible'));
    } else {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.08, rootMargin: '0px 0px -20px 0px' });
      reveals.forEach((el) => io.observe(el));
      // Failsafe: dam bao khong phan tu nao bi an neu tab chay nen
      setTimeout(() => {
        reveals.forEach((el) => el.classList.add('is-visible'));
      }, 1800);
    }
  }

  const counters = document.querySelectorAll('[data-count]');
  if (counters.length && !reduced) {
    const animateCounter = (el) => {
      const target = parseFloat(el.dataset.count);
      const decimals = parseInt(el.dataset.decimals || '0', 10);
      if (Number.isNaN(target)) return;
      const duration = 900;
      const start = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        const val = target * eased;
        el.textContent = decimals > 0 ? val.toFixed(decimals) : Math.round(val).toString();
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };

    if ('IntersectionObserver' in window) {
      const cio = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            animateCounter(entry.target);
            cio.unobserve(entry.target);
          }
        });
      }, { threshold: 0.4 });
      counters.forEach((el) => cio.observe(el));
    } else {
      counters.forEach(animateCounter);
    }
  }

  // Hieu ung thi sai (parallax) nhe tren hinh nen Hero
  const parallaxEls = document.querySelectorAll('[data-parallax]');
  if (parallaxEls.length && !reduced) {
    let ticking = false;
    const updateParallax = () => {
      const y = window.scrollY;
      parallaxEls.forEach((el) => {
        const speed = parseFloat(el.dataset.parallax) || 0.25;
        el.style.transform = `translate3d(0, ${Math.round(y * speed)}px, 0) scale(1.08)`;
      });
      ticking = false;
    };
    window.addEventListener('scroll', () => {
      if (!ticking) {
        requestAnimationFrame(updateParallax);
        ticking = true;
      }
    }, { passive: true });
    updateParallax();
  }

  // Hieu ung 3D tilt khi di chuot len the loi ich nhan su
  const tiltCards = document.querySelectorAll('[data-tilt]');
  if (tiltCards.length && !reduced) {
    tiltCards.forEach((card) => {
      card.addEventListener('mousemove', (e) => {
        const rect = card.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;
        const rx = (-y * 8).toFixed(2);
        const ry = (x * 8).toFixed(2);
        card.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-4px)`;
      });
      card.addEventListener('mouseleave', () => {
        card.style.transform = '';
      });
    });
  }
});

// ---------------- Stage 2 AI: SRI-01/04 & OKA-01 Client ----------------
(function initStage2Ai() {
  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function postJson(url, payload, csrf) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-csrf-token': csrf || '',
        'Accept': 'application/json',
      },
      body: JSON.stringify({ ...payload, _csrf: csrf }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) {
      const msg = typeof data.error === 'string'
        ? data.error
        : (data.error && data.error.message) || data.message || `Lỗi HTTP ${resp.status}`;
      throw new Error(msg);
    }
    return data.data !== undefined ? data.data : data;
  }

  // ---- OKA-01 Drawer & Page ----
  document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.getElementById('ai-widget-toggle');
    const drawer = document.getElementById('ai-widget-drawer');
    const closeBtn = document.getElementById('ai-widget-close');
    if (toggle && drawer) {
      toggle.addEventListener('click', () => {
        const nextHidden = !drawer.hasAttribute('hidden');
        if (nextHidden) drawer.setAttribute('hidden', '');
        else drawer.removeAttribute('hidden');
        toggle.setAttribute('aria-expanded', String(!nextHidden));
      });
      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          drawer.setAttribute('hidden', '');
          toggle.setAttribute('aria-expanded', 'false');
        });
      }
    }

    document.querySelectorAll('[data-oka-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ta = document.getElementById('oka-question');
        if (ta) ta.value = btn.dataset.okaPreset || '';
      });
    });

    document.querySelectorAll('[data-oka-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const csrf = form.dataset.csrf || '';
        const qInput = form.querySelector('[name="question"]');
        const question = qInput ? qInput.value.trim() : '';
        if (!question) return;

        const resultBox = form.id === 'oka-drawer-form'
          ? document.getElementById('oka-drawer-result')
          : document.getElementById('oka-page-result');
        if (!resultBox) return;

        resultBox.style.display = 'block';
        resultBox.innerHTML = '<div class="small muted">Đang tra cứu tài liệu ACTIVE theo quyền...</div>';

        try {
          const out = await postJson('/app/api/ai/oka/ask', { question }, csrf);
          renderOkaResult(resultBox, out, csrf);
        } catch (err) {
          resultBox.innerHTML = `<div class="ai-alert ai-alert-bad">${esc(err.message)}</div>`;
        }
      });
    });
  });

  function renderOkaResult(container, out, csrf) {
    if (out.unavailable || out.disabled) {
      container.innerHTML = `<div class="ai-alert ai-alert-warn">${esc(out.message || 'Python AI Service chưa chạy.')}</div>`;
      return;
    }
    let html = '';
    if (out.superseded_warnings && out.superseded_warnings.length) {
      for (const w of out.superseded_warnings) {
        html += `<div class="ai-alert ai-alert-warn">${esc(w.message)}</div>`;
      }
    }
    if (out.insufficient_evidence) {
      html += `<div class="ai-alert ai-alert-info"><strong>Chưa đủ căn cứ:</strong> ${esc(out.answer)}</div>`;
      if (out.missing_info_suggestions && out.missing_info_suggestions.length) {
        html += '<ul class="small" style="margin:6px 0 8px;padding-left:18px">';
        for (const h of out.missing_info_suggestions) html += `<li>${esc(h)}</li>`;
        html += '</ul>';
      }
    } else {
      const formatted = esc(out.answer).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      html += `<div class="ai-answer">${formatted}</div>`;
    }

    if (out.citations && out.citations.length) {
      html += '<div class="ai-citations">';
      for (const c of out.citations) {
        html += `<a class="ai-cite-chip" href="${esc(c.source_url)}" target="_blank" rel="noopener">${esc(c.doc_code)} v${esc(c.version)} · ${esc(c.section_ref)}</a>`;
      }
      html += '</div>';
    }

    html += `<div class="small muted" style="margin-top:8px">Chế độ: ${esc(out.provider_mode)} · Index: ${esc(out.index_version || '')}</div>`;

    if (out.run_id) {
      html += `
        <div class="btn-row" style="margin-top:8px" data-fb-group="${esc(out.run_id)}">
          <span class="small muted">Đánh giá:</span>
          <button type="button" class="btn btn-sm btn-ghost" data-fb-btn="HELPFUL">Đúng</button>
          <button type="button" class="btn btn-sm btn-ghost" data-fb-btn="INACCURATE">Sai</button>
          <button type="button" class="btn btn-sm btn-ghost" data-fb-btn="MISSING">Thiếu nguồn</button>
        </div>
      `;
    }
    container.innerHTML = html;

    const fbGroup = container.querySelector('[data-fb-group]');
    if (fbGroup) {
      fbGroup.querySelectorAll('[data-fb-btn]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await postJson('/app/api/ai/feedback', {
              run_id: Number(fbGroup.dataset.fbGroup),
              decision: btn.dataset.fbBtn,
            }, csrf);
            fbGroup.innerHTML = '<span class="small muted">Đã ghi nhận phản hồi của bạn.</span>';
          } catch (err) {
            fbGroup.innerHTML = `<span class="small" style="color:var(--bad)">${esc(err.message)}</span>`;
          }
        });
      });
    }
  }

  // ---- SRI-01 / SRI-04 Form Integration ----
  const FIELD_LABELS = {
    customer_name: 'Tên khách hàng',
    contact_name: 'Người liên hệ',
    phone: 'Điện thoại',
    email: 'Email',
    pickup_address: 'Điểm lấy hàng',
    delivery_address: 'Điểm giao hàng',
    cargo_desc: 'Mô tả hàng',
    weight_kg: 'Khối lượng (kg)',
    pickup_at: 'Thời gian lấy',
    storage_note: 'Bảo quản',
    vehicle_type: 'Loại xe',
    capacity_kg: 'Tải trọng (kg)',
    start_at: 'Bắt đầu thuê',
    end_at: 'Kết thúc thuê',
    purpose: 'Mục đích thuê',
    items: 'Dòng hàng kho',
    expected_in_at: 'Nhập kho dự kiến',
    expected_out_at: 'Xuất kho dự kiến',
  };

  function applySriToForm(data, formEl) {
    if (!formEl || !data || !data.fields) return;
    const setVal = (name, val) => {
      const el = formEl.querySelector(`[name="${name}"]`);
      if (el && val !== null && val !== undefined && String(val).trim() !== '') {
        el.value = String(val);
      }
    };

    const f = data.fields;
    for (const [k, obj] of Object.entries(f)) {
      if (!obj || obj.below_threshold) continue;
      if (k === 'items' && Array.isArray(obj.value)) {
        const container = document.getElementById('item-rows');
        if (container) {
          const tpl = container.querySelector('template');
          while (container.querySelectorAll('[data-row]').length < obj.value.length && tpl) {
            container.appendChild(tpl.content.cloneNode(true));
          }
          const rows = container.querySelectorAll('[data-row]');
          obj.value.forEach((it, idx) => {
            if (!rows[idx]) return;
            const n = rows[idx].querySelector('[name="item_name"]');
            const u = rows[idx].querySelector('[name="item_unit"]');
            const q = rows[idx].querySelector('[name="item_qty"]');
            if (n) n.value = it.item_name || '';
            if (u) u.value = it.unit || '';
            if (q) q.value = it.qty || '';
          });
        }
      } else {
        setVal(k, obj.value);
      }
    }
    setVal('note', data.raw_text);
    const runInput = document.getElementById('ai_run_id');
    const decInput = document.getElementById('ai_decision');
    if (runInput && data.run_id) runInput.value = String(data.run_id);
    if (decInput) decInput.value = 'ACCEPTED';
  }

  document.addEventListener('DOMContentLoaded', () => {
    const panel = document.querySelector('.ai-sri-panel');
    if (!panel) return;

    const mode = panel.dataset.mode || 'internal';
    const endpoint = panel.dataset.sriEndpoint;
    const csrf = panel.dataset.csrf || '';
    const reloadBase = panel.dataset.reloadBase || '';
    const formEl = mode === 'public'
      ? document.querySelector('form[action="/yeu-cau"]')
      : document.getElementById('sales-request-form');

    // Tu dong dien du lieu vua luu truoc khi reload service_type
    const pendingRaw = sessionStorage.getItem('sri_pending_apply');
    if (pendingRaw && formEl) {
      try {
        const pending = JSON.parse(pendingRaw);
        const currentSvcEl = formEl.querySelector('[name="service_type"]');
        if (pending && currentSvcEl && currentSvcEl.value === pending.targetService) {
          sessionStorage.removeItem('sri_pending_apply');
          const ta = document.getElementById('sri-raw-text');
          if (ta && pending.raw_text) ta.value = pending.raw_text;
          applySriToForm(pending.data, formEl);
          const resultBox = document.getElementById('sri-result');
          if (resultBox) renderSriResult(resultBox, pending.data, formEl, mode, reloadBase, csrf, true);
        }
      } catch {
        sessionStorage.removeItem('sri_pending_apply');
      }
    }

    // Theo doi neu SAL chinh sua o duoc dien boi AI -> danh dau EDITED
    if (formEl) {
      formEl.addEventListener('input', () => {
        const runInput = document.getElementById('ai_run_id');
        const decInput = document.getElementById('ai_decision');
        if (runInput && runInput.value && decInput && decInput.value === 'ACCEPTED') {
          decInput.value = 'EDITED';
        }
      });
    }

    const sampleBtn = document.getElementById('sri-sample-btn');
    if (sampleBtn) {
      sampleBtn.addEventListener('click', () => {
        const ta = document.getElementById('sri-raw-text');
        if (ta) {
          ta.value = 'cty Minh Phat, nguoi lien he: anh Nam - sdt 090 123 4567\ncan van tai 2 tấn thiet bi dien may\ndiem lay: KCN Tan Binh tphcm\ndiem giao: KCN VSIP1 bd\nngay mai luc 9h30';
        }
      });
    }

    const analyzeBtn = document.getElementById('sri-analyze-btn') || document.getElementById('sri-review-btn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', async () => {
        const ta = document.getElementById('sri-raw-text');
        const resultBox = document.getElementById('sri-result');
        if (!ta || !resultBox) return;
        const rawText = ta.value.trim();
        if (!rawText) {
          resultBox.style.display = 'block';
          resultBox.innerHTML = '<div class="ai-alert ai-alert-warn">Vui lòng nhập nội dung cần phân tích.</div>';
          return;
        }

        const svcSelect = formEl ? formEl.querySelector('[name="service_type"]') : null;
        const hint = panel.dataset.serviceHint || (svcSelect && svcSelect.value ? svcSelect.value : null);

        resultBox.style.display = 'block';
        resultBox.innerHTML = '<div class="small muted">Đang chuẩn hóa tiếng Việt và trích xuất trường...</div>';

        try {
          const out = await postJson(endpoint, { raw_text: rawText, service_type_hint: hint }, csrf);
          renderSriResult(resultBox, out, formEl, mode, reloadBase, csrf, false);
        } catch (err) {
          resultBox.innerHTML = `<div class="ai-alert ai-alert-bad">${esc(err.message)}</div>`;
        }
      });
    }

    const waaBtn = document.getElementById('waa-run-btn');
    const waaEndpoint = panel.dataset.waaEndpoint;
    if (waaBtn && waaEndpoint) {
      waaBtn.addEventListener('click', async () => {
        const ta = document.getElementById('sri-raw-text');
        const resultBox = document.getElementById('sri-result');
        if (!ta || !resultBox) return;
        const rawText = ta.value.trim();
        if (!rawText) {
          resultBox.style.display = 'block';
          resultBox.innerHTML = '<div class="ai-alert ai-alert-warn">Vui lòng nhập nội dung để Agent WAA-01 xử lý.</div>';
          return;
        }
        const svcSelect = formEl ? formEl.querySelector('[name="service_type"]') : null;
        const hint = panel.dataset.serviceHint || (svcSelect && svcSelect.value ? svcSelect.value : null);

        resultBox.style.display = 'block';
        resultBox.innerHTML = '<div class="small muted">Đang chạy Python Agent WAA-01 (5 bước kiểm soát)...</div>';

        try {
          const out = await postJson(waaEndpoint, { raw_text: rawText, service_type_hint: hint }, csrf);
          renderSriResult(resultBox, out, formEl, mode, reloadBase, csrf, false);
        } catch (err) {
          resultBox.innerHTML = `<div class="ai-alert ai-alert-bad">${esc(err.message)}</div>`;
        }
      });
    }
  });

  function renderSriResult(container, out, formEl, mode, reloadBase, csrf, alreadyApplied) {
    if (out.disabled) {
      container.style.display = 'block';
      container.innerHTML = `<div class="ai-alert ai-alert-warn">${esc(out.message)}</div>`;
      return;
    }

    container.style.display = 'block';
    let html = '';

    if (out.trace && out.trace.length) {
      html += '<div class="ai-trace-box">';
      html += `<div class="small"><strong>Agent WAA-01 Trace</strong> · Trạng thái: <span class="badge badge-warn">${esc(out.status || 'AWAITING_SAL_APPROVAL')}</span> · Engine: <span class="mono">${esc(out.engine_source || out.engine || out.provider_mode)}</span> (${esc(out.steps_executed)}/${esc(out.max_steps || 8)} bước)</div>`;
      html += '<ol class="ai-trace-list">';
      for (const st of out.trace) {
        html += `<li><span class="mono">${esc(st.tool)}</span>: ${esc(st.summary)} <span class="small muted">(${esc(st.latency_ms)}ms)</span></li>`;
      }
      html += '</ol></div>';
    }

    html += '<div class="ai-diff-grid">';
    html += `<div><div class="small muted" style="margin-bottom:4px"><strong>Nội dung gốc (giữ nguyên)</strong></div><div class="ai-diff-box">${esc(out.raw_text)}</div></div>`;
    html += `<div><div class="small muted" style="margin-bottom:4px"><strong>Bản chuẩn hóa (SRI-01)</strong></div><div class="ai-diff-box is-norm">${esc(out.normalized_text)}</div></div>`;
    html += '</div>';

    if (out.changes && out.changes.length) {
      html += '<div class="small" style="margin-bottom:8px"><strong>Điểm đã chuẩn hóa:</strong> ';
      html += out.changes.map((c) => `<span class="badge badge-info">${esc(c.before)} → ${esc(c.after)}</span>`).join(' ');
      html += '</div>';
    }

    if (out.ambiguous_warnings && out.ambiguous_warnings.length) {
      for (const w of out.ambiguous_warnings) {
        html += `<div class="ai-alert ai-alert-warn"><strong>Cảnh báo mơ hồ:</strong> ${esc(w.message)}</div>`;
      }
    }

    if (out.conflicts && out.conflicts.length) {
      for (const cf of out.conflicts) {
        html += `<div class="ai-alert ai-alert-bad"><strong>Kiểm tra Stage 1:</strong> ${esc(cf.message)}</div>`;
      }
    }

    const svc = out.service_classification || {};
    html += `<div class="small" style="margin-bottom:8px"><strong>Phân loại đề xuất:</strong> <span class="badge badge-ok">${esc(svc.value || 'UNKNOWN')}</span> (độ tin cậy ${Math.round((svc.confidence || 0) * 100)}%)</div>`;
    if (svc.warning) {
      html += `<div class="ai-alert ai-alert-warn">${esc(svc.warning)}</div>`;
    }

    const fieldEntries = Object.entries(out.fields || {});
    if (fieldEntries.length) {
      html += '<table style="margin-bottom:10px"><thead><tr><th>Trường</th><th>Giá trị đề xuất</th><th>Nguồn gốc (Span)</th><th class="num">Tin cậy</th></tr></thead><tbody>';
      for (const [k, obj] of fieldEntries) {
        if (!obj) continue;
        const displayVal = Array.isArray(obj.value)
          ? obj.value.map((it) => `${it.qty} ${it.unit} ${it.item_name}`).join('; ')
          : String(obj.value);
        html += `<tr>
          <td><strong>${esc(FIELD_LABELS[k] || k)}</strong></td>
          <td>${esc(displayVal)}${obj.warning ? `<div class="small" style="color:var(--bad)">${esc(obj.warning)}</div>` : ''}</td>
          <td class="mono small">${esc(obj.source_span)}</td>
          <td class="num"><span class="badge badge-${obj.below_threshold ? 'bad' : 'ok'}">${Math.round((obj.confidence || 0) * 100)}%</span></td>
        </tr>`;
      }
      html += '</tbody></table>';
    }

    if (out.clarification_questions && out.clarification_questions.length) {
      html += '<div class="ai-alert ai-alert-info"><strong>Câu hỏi làm rõ gợi ý (SRI-05 · không tự gửi khách):</strong><ol style="margin:6px 0 0;padding-left:18px">';
      for (const q of out.clarification_questions) {
        html += `<li>${esc(q)}</li>`;
      }
      html += '</ol>';
      if (out.draft_customer_message) {
        html += `<div style="margin-top:8px"><textarea id="waa-draft-msg" rows="3" style="width:100%;font-size:12.5px" readonly>${esc(out.draft_customer_message)}</textarea><button type="button" class="btn btn-sm btn-ghost" id="waa-copy-msg" style="margin-top:4px">Sao chép tin nhắn nháp</button></div>`;
      }
      html += '</div>';
    }

    if (out.sop_citations && out.sop_citations.length) {
      html += '<div class="small" style="margin-bottom:8px"><strong>SOP / Policy liên quan (OKA-01):</strong><div class="ai-citations">';
      for (const c of out.sop_citations) {
        html += `<a class="ai-cite-chip" href="${esc(c.source_url)}" target="_blank" rel="noopener">${esc(c.doc_code)} v${esc(c.version)} · ${esc(c.section_ref)}</a>`;
      }
      html += '</div></div>';
    }

    if (mode !== 'review' && formEl) {
      html += `<div class="btn-row">
        <button type="button" class="btn btn-sm btn-ok" id="sri-apply-btn">${alreadyApplied ? 'Đã áp dụng vào biểu mẫu' : 'Áp dụng vào biểu mẫu'}</button>
        <span class="small muted">Chế độ: ${esc(out.engine_source || out.provider_mode)} (${esc(out.model_version || '')}) · Vui lòng kiểm tra lại trước khi gửi.</span>
      </div>`;
    } else if (out.run_id && mode === 'review') {
      html += `<div class="btn-row" data-sri-fb="${esc(out.run_id)}">
        <span class="small muted">Kết quả rà soát:</span>
        <button type="button" class="btn btn-sm btn-ghost" data-sri-fb-btn="ACCEPTED">Chuẩn xác</button>
        <button type="button" class="btn btn-sm btn-ghost" data-sri-fb-btn="REJECTED">Chưa đúng</button>
      </div>`;
    }

    container.innerHTML = html;

    const copyMsgBtn = container.querySelector('#waa-copy-msg');
    if (copyMsgBtn) {
      copyMsgBtn.addEventListener('click', async () => {
        const msgEl = container.querySelector('#waa-draft-msg');
        if (!msgEl) return;
        try {
          await navigator.clipboard.writeText(msgEl.value);
          copyMsgBtn.textContent = 'Đã sao chép';
        } catch {
          msgEl.select();
          document.execCommand('copy');
          copyMsgBtn.textContent = 'Đã sao chép';
        }
      });
    }

    const applyBtn = container.querySelector('#sri-apply-btn');
    if (applyBtn && formEl) {
      applyBtn.addEventListener('click', () => {
        const targetSvc = svc.value && ['TRANSPORT', 'RENTAL', 'WAREHOUSE'].includes(svc.value) ? svc.value : '';
        const svcSelect = formEl.querySelector('[name="service_type"]');
        if (targetSvc && svcSelect && svcSelect.value !== targetSvc && reloadBase) {
          sessionStorage.setItem('sri_pending_apply', JSON.stringify({
            targetService: targetSvc,
            raw_text: out.raw_text,
            data: out,
          }));
          window.location.href = reloadBase + encodeURIComponent(targetSvc);
          return;
        }
        applySriToForm(out, formEl);
        applyBtn.textContent = 'Đã điền vào biểu mẫu (kiểm tra lại trước khi gửi)';
      });
    }

    const fbGroup = container.querySelector('[data-sri-fb]');
    if (fbGroup) {
      fbGroup.querySelectorAll('[data-sri-fb-btn]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await postJson('/app/api/ai/feedback', {
              run_id: Number(fbGroup.dataset.sriFb),
              decision: btn.dataset.sriFbBtn,
            }, csrf);
            fbGroup.innerHTML = '<span class="small muted">Đã ghi nhận đánh giá rà soát.</span>';
          } catch (err) {
            fbGroup.innerHTML = `<span class="small" style="color:var(--bad)">${esc(err.message)}</span>`;
          }
        });
      });
    }
  }
})();
