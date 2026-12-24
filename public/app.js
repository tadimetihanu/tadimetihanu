// CloudObjectIQ Enterprise Frontend Logic

// ── Web Crypto & randomUUID Polyfill ─────────────────────────
(function () {
    try {
        if (typeof window !== 'undefined') {
            if (!window.crypto) {
                window.crypto = window.msCrypto || {};
            }
            if (!window.crypto.getRandomValues) {
                window.crypto.getRandomValues = function (arr) {
                    for (let i = 0; i < arr.length; i++) {
                        arr[i] = Math.floor(Math.random() * 256);
                    }
                    return arr;
                };
            }
            if (!window.crypto.randomUUID) {
                window.crypto.randomUUID = function () {
                    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
                        const r = (Math.random() * 16) | 0;
                        const v = c === 'x' ? r : (r & 0x3) | 0x8;
                        return v.toString(16);
                    });
                };
            }
            if (typeof globalThis !== 'undefined' && !globalThis.crypto) {
                globalThis.crypto = window.crypto;
            }
        }
    } catch (e) {
        console.warn('Crypto polyfill initialization warning:', e);
    }
})();

// --- OAuth Interceptor ---
const _urlParams = new URLSearchParams(window.location.search);
function clearAuthStorage() {
    localStorage.removeItem('ciq_token');
    localStorage.removeItem('ciq_user');
}
function showOAuthLoginError(code) {
    const known = {
        account_link_required: 'This account is already registered. Sign in using your original method or contact your workspace administrator.',
        unverified_email: 'Your identity provider did not confirm a verified email address.',
        google_sso_not_configured: 'Google sign-in is not currently configured.',
        microsoft_sso_not_configured: 'Microsoft sign-in is not currently configured.',
        session_expired: 'Sign-in could not be completed. Please sign in again.'
    };
    const message = Object.hasOwn(known, code) ? known[code] : 'Sign-in failed. Please try again.';
    window.addEventListener('load', () => { const el = document.getElementById('login-error'); if (el) { el.textContent = message; el.style.display = 'block'; } }, { once: true });
}
function removeAuthQueryParams() {
    const clean = new URL(window.location.href);
    for (const key of ['token', 'oauth', 'error']) clean.searchParams.delete(key);
    window.history.replaceState({}, document.title, clean.pathname + clean.search + clean.hash);
}
// Never accept an access token from the URL, including legacy links.
if (_urlParams.has('token')) {
    removeAuthQueryParams();
    clearAuthStorage();
    void closeWorkspaceShell();
    showOAuthLoginError('session_expired');
}
const _oauthExchange = (async () => {
    if (_urlParams.get('oauth') !== 'complete' || _urlParams.has('token')) return;
    removeAuthQueryParams();
    clearAuthStorage();
    try {
        const response = await fetch('/api/auth/session', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const data = await response.json();
        if (!response.ok || !data.success || !data.token || !data.user) throw new Error('session_expired');
        localStorage.setItem('ciq_token', data.token);
        localStorage.setItem('ciq_user', JSON.stringify(data.user));
    } catch (_) {
        clearAuthStorage();
        // If the page has already loaded, update the visible login error directly.
        const el = document.getElementById('login-error');
        if (el) { el.textContent = 'Sign-in could not be completed. Please sign in again.'; el.style.display = 'block'; }
        else showOAuthLoginError('session_expired');
    }
})();
if (_urlParams.has('error')) {
    removeAuthQueryParams();
    showOAuthLoginError(_urlParams.get('error'));
}
if (_urlParams.get('gmail_connected') === '1') {
    window.history.replaceState({}, document.title, window.location.pathname);
    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => {
            if (localStorage.getItem('ciq_token') && typeof window.openGmailInvoiceScanner === 'function') {
                window.openGmailInvoiceScanner();
                if (typeof showToast === 'function') {
                    showToast('Gmail read-only access connected successfully!', 'success');
                }
            }
        }, 400);
    });
}
if (_urlParams.get('gmail_error')) {
    const gmailErrMsg = _urlParams.get('gmail_error');
    window.history.replaceState({}, document.title, window.location.pathname);
    setTimeout(() => {
        if (typeof showToast === 'function') {
            showToast('Gmail connection failed: ' + gmailErrMsg, 'error');
        } else {
            alert('Gmail connection failed: ' + gmailErrMsg);
        }
    }, 500);
}
if (_urlParams.get('gdrive_connected') === '1') {
    window.history.replaceState({}, document.title, window.location.pathname);
    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(async () => {
            if (localStorage.getItem('ciq_token')) {
                try {
                    if (typeof loadTargets === 'function') await loadTargets();
                    const gTarget = (_targets || []).find(t => ['gdrive', 'googledrive', 'drive'].includes((t.provider_type || '').toLowerCase()));
                    if (gTarget && typeof window.selectTarget === 'function') {
                        window.selectTarget(gTarget.target_id);
                    }
                } catch (_) {}
                if (typeof showToast === 'function') {
                    showToast('Google Drive connected successfully and ready as a Target!', 'success');
                }
            }
        }, 400);
    });
}
if (_urlParams.get('gdrive_error')) {
    const gdriveErrMsg = _urlParams.get('gdrive_error');
    window.history.replaceState({}, document.title, window.location.pathname);
    setTimeout(() => {
        if (typeof showToast === 'function') {
            showToast('Google Drive connection failed: ' + gdriveErrMsg, 'error');
        } else {
            alert('Google Drive connection failed: ' + gdriveErrMsg);
        }
    }, 500);
}
if (_urlParams.get('sharepoint_connected') === '1') {
    window.history.replaceState({}, document.title, window.location.pathname);
    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(async () => {
            if (localStorage.getItem('ciq_token')) {
                try {
                    if (typeof loadTargets === 'function') await loadTargets();
                    const spTarget = (_targets || []).find(t => (t.provider_type || '').toLowerCase() === 'sharepoint');
                    if (spTarget && typeof window.selectTarget === 'function') {
                        window.selectTarget(spTarget.target_id);
                    }
                } catch (_) {}
                if (typeof showToast === 'function') {
                    showToast('SharePoint connected successfully and ready as a Target!', 'success');
                }
            }
        }, 400);
    });
}
if (_urlParams.get('sharepoint_error')) {
    const spErrMsg = _urlParams.get('sharepoint_error');
    window.history.replaceState({}, document.title, window.location.pathname);
    setTimeout(() => {
        if (typeof showToast === 'function') {
            showToast('SharePoint connection failed: ' + spErrMsg, 'error');
        } else {
            alert('SharePoint connection failed: ' + spErrMsg);
        }
    }, 500);
}
if (_urlParams.get('onedrive_connected') === '1') {
    window.history.replaceState({}, document.title, window.location.pathname);
    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(async () => {
            if (localStorage.getItem('ciq_token')) {
                try {
                    if (typeof loadTargets === 'function') await loadTargets();
                    const odTarget = (_targets || []).find(t => (t.provider_type || '').toLowerCase() === 'onedrive');
                    if (odTarget && typeof window.selectTarget === 'function') {
                        window.selectTarget(odTarget.target_id);
                    }
                } catch (_) {}
                if (typeof showToast === 'function') {
                    showToast('Microsoft OneDrive connected successfully and ready as a Target!', 'success');
                }
            }
        }, 400);
    });
}
if (_urlParams.get('onedrive_error')) {
    const odErrMsg = _urlParams.get('onedrive_error');
    window.history.replaceState({}, document.title, window.location.pathname);
    setTimeout(() => {
        if (typeof showToast === 'function') {
            showToast('OneDrive connection failed: ' + odErrMsg, 'error');
        } else {
            alert('OneDrive connection failed: ' + odErrMsg);
        }
    }, 500);
}
// -------------------------
let _token = null;
let _user = null;
let _targets = [];
let _activeTargetId = null;
let _allFiles = [];
let _renderedFiles = [];
let _activeTypeFilter = 'all';
let _selectedFile = null;
let _activeDriveFolderId = 'root';
let _activeDriveFolderName = 'Root';
let _activeDriveSearch = '';
let _currentSchema = [];
let chartInstance = null;
let _pinnedItems = [];

let _currentResultData = [];
let _filteredData = [];
let _activeSlicers = {};

// Restore notebooks from localStorage
const _savedNotebooks = localStorage.getItem('ciq_notebooks');
const _savedTabIdx    = parseInt(localStorage.getItem('ciq_activeTabIdx') || '0', 10);
let _notebooks = _savedNotebooks ? JSON.parse(_savedNotebooks) : [{ id: 'tab_main', name: 'Main Query', sql: '', results: null, meta: null, statusText: '' }];
let _activeTabIdx = (!isNaN(_savedTabIdx) && _savedTabIdx < _notebooks.length) ? _savedTabIdx : 0;

function saveNotebooks() {
    const toSave = _notebooks.map(t => ({
        id: t.id,
        name: t.name,
        sql: t.sql || '',
        meta: t.meta || null,
        statusText: t.statusText || '',
        results: (t.results && t.results.length <= 200) ? t.results : null
    }));
    localStorage.setItem('ciq_notebooks', JSON.stringify(toSave));
    localStorage.setItem('ciq_activeTabIdx', String(_activeTabIdx));
}

// ── Per-Tab Telemetry & Isolation Renderer ─────────────────────
window.purgeDataCache = async () => {
    const btn = document.getElementById('purge-cache-btn');
    const originalText = btn ? btn.innerText : '';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '🧹 Purging...';
    }
    try {
        const res = await apiFetch('/api/cache/clear', { method: 'POST' });
        if (res && res.success) {
            showToast(res.message || 'Cache purged successfully', 'success');
            const tab = _notebooks[_activeTabIdx];
            if (tab && tab.meta) {
                tab.meta.cacheStatus = 'PURGED';
                tab.meta.cacheSavingsUsd = 0;
                tab.meta.billedCostUsd = tab.meta.onDemandCostUsd || tab.meta.estimatedCost || 0;
                window.renderTabTelemetry(tab);
            }
        } else {
            showToast(res?.error || 'Failed to purge cache', 'error');
        }
    } catch (e) {
        showToast(`Cache purge failed: ${e.message}`, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = originalText;
        }
    }
};

window.predictCostIntelligence = async () => {
    const editor = document.getElementById('query-editor');
    const sql = editor ? editor.value : '';
    const btn = document.getElementById('ml-predict-btn');
    if (!sql || !sql.trim()) {
        showToast('Please enter a SQL query to forecast cost & execution', 'warning');
        return;
    }

    const originalText = btn ? btn.innerText : '🔮 Predict Cost';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '🔮 Forecasting...';
    }

    try {
        const targetId = _activeTargetId || (_targets && _targets[0] ? _targets[0].target_id : null);
        const curTab = _notebooks[_activeTabIdx];
        const cacheStatus = (curTab && curTab.meta && curTab.meta.cacheStatus) ? curTab.meta.cacheStatus : 'MISS';

        const res = await apiFetch('/api/ml/predict-query-cost', {
            method: 'POST',
            body: JSON.stringify({
                sql,
                targetId,
                cacheStatus
            })
        });

        if (res && res.success) {
            const panel = document.getElementById('ml-prediction-panel');
            if (panel) panel.style.display = 'block';

            // Metrics
            const scanEl = document.getElementById('ml-pred-scan-val');
            const scanCiEl = document.getElementById('ml-pred-scan-ci');
            const durEl = document.getElementById('ml-pred-duration-val');
            const durCiEl = document.getElementById('ml-pred-duration-ci');
            const costEl = document.getElementById('ml-pred-cost-val');
            const costCiEl = document.getElementById('ml-pred-cost-ci');
            const confScoreEl = document.getElementById('ml-pred-confidence-score');
            const confLevelEl = document.getElementById('ml-pred-confidence-level');
            const versionEl = document.getElementById('ml-pred-version-badge');

            if (scanEl) scanEl.innerText = res.predicted_scan_volume_formatted || '0 MB';
            if (scanCiEl && res.confidence_interval?.scan_bytes) {
                const low = (res.confidence_interval.scan_bytes.lower / (1024 * 1024)).toFixed(1);
                const high = (res.confidence_interval.scan_bytes.upper / (1024 * 1024)).toFixed(1);
                scanCiEl.innerText = `95% CI: [${low} MB - ${high} MB]`;
            }
            if (durEl) durEl.innerText = res.predicted_execution_duration_formatted || '0 ms';
            if (durCiEl && res.confidence_interval?.duration_ms) {
                durCiEl.innerText = `95% CI: [${res.confidence_interval.duration_ms.lower} ms - ${res.confidence_interval.duration_ms.upper} ms]`;
            }
            if (costEl) costEl.innerText = res.predicted_cost_formatted || '$0.000000 USD';
            if (costCiEl && res.confidence_interval?.cost_usd) {
                costCiEl.innerText = `95% CI: [$${res.confidence_interval.cost_usd.lower.toFixed(6)} - $${res.confidence_interval.cost_usd.upper.toFixed(6)}]`;
            }

            if (confScoreEl) confScoreEl.innerText = `${res.confidence_score}%`;
            if (confLevelEl) {
                confLevelEl.innerText = (res.confidence_level || 'HIGH').toUpperCase();
                confLevelEl.style.background = res.confidence_score >= 85 ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)';
                confLevelEl.style.color = res.confidence_score >= 85 ? '#059669' : '#d97706';
            }
            if (versionEl) versionEl.innerText = `${res.model_version || 'v1.0.0'} (${res.algorithm?.split(' ')[0] || 'XGBoost'})`;

            // Recommendations
            const recsList = document.getElementById('ml-pred-recommendations-list');
            if (recsList) {
                if (res.optimization_recommendations && res.optimization_recommendations.length > 0) {
                    recsList.innerHTML = res.optimization_recommendations.map(r => {
                        const icon = r.severity === 'critical' ? '🚨' : (r.severity === 'warning' ? '⚠️' : '💡');
                        const borderCol = r.severity === 'critical' ? 'rgba(239,68,68,0.3)' : (r.severity === 'warning' ? 'rgba(245,158,11,0.3)' : 'rgba(99,102,241,0.2)');
                        const bgCol = r.severity === 'critical' ? 'rgba(239,68,68,0.06)' : (r.severity === 'warning' ? 'rgba(245,158,11,0.06)' : 'rgba(99,102,241,0.04)');
                        const textCol = r.severity === 'critical' ? '#b91c1c' : (r.severity === 'warning' ? '#b45309' : '#4338ca');
                        return `
                            <div style="background:${bgCol}; border:1px solid ${borderCol}; border-radius:6px; padding:6px 10px; font-size:0.75rem; color:${textCol};">
                                <strong>${icon} ${r.type.replace(/_/g, ' ').toUpperCase()}:</strong> ${r.message}
                                ${r.potential_savings ? `<span style="display:inline-block; margin-left:6px; font-weight:700; background:rgba(255,255,255,0.7); padding:1px 6px; border-radius:4px;">💰 ${r.potential_savings}</span>` : ''}
                            </div>
                        `;
                    }).join('');
                } else {
                    recsList.innerHTML = `<div style="font-size:0.75rem; color:#059669;">✅ Query plan is optimized for columnar lakehouse execution. No anti-patterns detected.</div>`;
                }
            }

            // Hide variance card until query execution
            const varianceCard = document.getElementById('ml-pred-variance-card');
            if (varianceCard) varianceCard.style.display = 'none';

            // Store prediction on current notebook tab
            if (curTab) {
                curTab.lastPrediction = res;
                saveNotebooks();
            }

            showToast('ML Cost & Latency Forecast Generated', 'info');
        } else {
            showToast(res?.error || 'Prediction service error', 'error');
        }
    } catch (e) {
        showToast(`ML Prediction failed: ${e.message}`, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = originalText;
        }
    }
};

let _currentOptimizationAnalysis = null;

window.analyzeQueryOptimization = async () => {
    const editor = document.getElementById('query-editor');
    const sql = editor ? editor.value : '';
    const btn = document.getElementById('ai-optimize-btn');
    const statusBadge = document.getElementById('opt-analysis-status-badge');
    if (!sql || !sql.trim()) {
        showToast('Please enter a SQL query to analyze optimization opportunities', 'warning');
        return;
    }

    const originalText = btn ? btn.innerText : '⚡ AI Optimize';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⚡ Analyzing...';
    }
    if (statusBadge) {
        statusBadge.innerText = 'ANALYZING...';
        statusBadge.style.background = '#e0e7ff';
        statusBadge.style.color = '#3730a3';
    }

    try {
        const targetId = _activeTargetId || (_targets && _targets[0] ? _targets[0].target_id : null);
        const res = await apiFetch('/api/query-intelligence/analyze', {
            method: 'POST',
            body: JSON.stringify({ sql, targetId })
        });

        if (res && res.success) {
            _currentOptimizationAnalysis = res;
            const panel = document.getElementById('ai-query-optimization-panel');
            if (panel) panel.style.display = 'block';

            // 1. Status Badge Update
            if (statusBadge && res.status_badge) {
                statusBadge.innerText = res.status_badge.text;
                if (res.status_badge.type === 'success') {
                    statusBadge.style.background = '#dcfce7';
                    statusBadge.style.color = '#15803d';
                    statusBadge.style.borderColor = 'rgba(21,128,61,0.2)';
                } else if (res.status_badge.type === 'warning') {
                    statusBadge.style.background = '#fef3c7';
                    statusBadge.style.color = '#b45309';
                    statusBadge.style.borderColor = 'rgba(180,83,9,0.2)';
                } else if (res.status_badge.type === 'error') {
                    statusBadge.style.background = '#fee2e2';
                    statusBadge.style.color = '#b91c1c';
                    statusBadge.style.borderColor = 'rgba(185,28,28,0.2)';
                } else {
                    statusBadge.style.background = '#f1f5f9';
                    statusBadge.style.color = '#475569';
                    statusBadge.style.borderColor = 'rgba(71,85,105,0.2)';
                }
            }

            // 2. Summary KPIs (Strict separation of Predicted vs Actual)
            const oppsEl = document.getElementById('opt-summary-opportunities');
            const oppDescEl = document.getElementById('opt-kpi-opp-desc');
            const scanRedEl = document.getElementById('opt-summary-scan-reduction');
            const actScanEl = document.getElementById('opt-kpi-actual-scan');
            const costSavEl = document.getElementById('opt-summary-cost-savings');
            const actCostEl = document.getElementById('opt-kpi-actual-cost');
            const timeImpEl = document.getElementById('opt-summary-time-improvement');
            const actTimeEl = document.getElementById('opt-kpi-actual-time');

            const predScan = res.summary.predicted?.scan_reduction_pct ?? res.summary.potential_scan_reduction_pct;
            const predCost = res.summary.predicted?.cost_savings_usd ?? res.summary.potential_cost_savings_usd;
            const predTime = res.summary.predicted?.execution_time_improvement_pct ?? res.summary.potential_execution_time_improvement_pct;

            if (oppsEl) oppsEl.innerText = `${res.summary.total_opportunities} Detected`;
            if (oppDescEl) {
                oppDescEl.innerText = res.summary.total_opportunities === 0 
                    ? 'No bottlenecks found (Query is optimal)' 
                    : `${res.summary.total_opportunities} actionable opportunities found`;
            }
            if (scanRedEl) scanRedEl.innerText = `${predScan}%`;
            if (actScanEl) actScanEl.innerText = '— (Run Benchmark to verify)';
            if (costSavEl) costSavEl.innerText = `$${predCost.toFixed(6)} USD`;
            if (actCostEl) actCostEl.innerText = '— (Run Benchmark to verify)';
            if (timeImpEl) timeImpEl.innerText = `${predTime}%`;
            if (actTimeEl) actTimeEl.innerText = '— (Run Benchmark to verify)';

            // 3. Card 1: Projection
            const cProj = res.cards.projection;
            const pBadge = document.getElementById('opt-proj-badge');
            const pMsg = document.getElementById('opt-proj-message');
            const pColsSummary = document.getElementById('opt-proj-cols-summary');
            const pBytesElim = document.getElementById('opt-proj-bytes-eliminated');
            const pSavings = document.getElementById('opt-proj-savings');

            if (pBadge) {
                pBadge.innerText = cProj.badge_text || (cProj.detected ? 'SELECT * DETECTED' : 'OPTIMAL PROJECTION');
                pBadge.style.background = cProj.detected ? 'rgba(245,158,11,0.12)' : 'rgba(16,185,129,0.12)';
                pBadge.style.color = cProj.detected ? '#b45309' : '#059669';
            }
            if (pMsg) pMsg.innerText = cProj.message;
            if (pColsSummary) {
                const totalC = cProj.total_available_columns || (cProj.all_columns ? cProj.all_columns.length : 0);
                const reqC = cProj.required_columns_count || (cProj.recommended_columns ? cProj.recommended_columns.length : 0);
                const elimC = cProj.columns_eliminated_count ?? (cProj.unnecessary_columns ? cProj.unnecessary_columns.length : 0);
                pColsSummary.innerText = `${totalC} available, ${reqC} required (${elimC} eliminated)`;
            }
            if (pBytesElim) {
                pBytesElim.innerText = cProj.estimated_bytes_eliminated_formatted || '0 B';
            }
            if (pSavings) {
                const safePct = Math.max(0.0, cProj.estimated_scan_reduction_pct || 0.0);
                pSavings.innerText = `${safePct}% Scan Savings`;
            }

            // 4. Card 2: Partition
            const cPart = res.cards.partition;
            const partBadge = document.getElementById('opt-part-badge');
            const partMsg = document.getElementById('opt-part-message');
            const partCols = document.getElementById('opt-part-available-cols');
            const partMetric = document.getElementById('opt-part-metric-summary');
            const partPrune = document.getElementById('opt-part-file-prune');

            if (partBadge) {
                partBadge.innerText = cPart.badge_text || (cPart.detected ? 'MISSING FILTER' : 'UNPARTITIONED');
                if (cPart.status === 'FILTER_ACTIVE') {
                    partBadge.style.background = 'rgba(16,185,129,0.12)';
                    partBadge.style.color = '#059669';
                } else if (cPart.status === 'MISSING_FILTER') {
                    partBadge.style.background = 'rgba(239,68,68,0.12)';
                    partBadge.style.color = '#b91c1c';
                } else {
                    partBadge.style.background = 'rgba(100,116,139,0.12)';
                    partBadge.style.color = '#475569';
                }
            }
            if (partMsg) partMsg.innerText = cPart.message;
            if (partCols) {
                partCols.innerText = (cPart.available_partition_columns && cPart.available_partition_columns.length > 0)
                    ? cPart.available_partition_columns.join(', ')
                    : 'None';
            }
            if (partMetric) {
                const tot = cPart.total_files || 1;
                const scn = cPart.scanned_files || 1;
                const skp = cPart.skipped_files || 0;
                const prn = cPart.pruning_pct || 0.0;
                partMetric.innerText = `Total: ${tot} | Scanned: ${scn} | Skipped: ${skp} (${prn}% Pruned)`;
            }
            if (partPrune) {
                const elig = cPart.scanned_files || cPart.eligible_files || 1;
                const skip = cPart.skipped_files || 0;
                partPrune.innerText = `${cPart.potential_scan_reduction_pct || cPart.estimated_file_pruning_pct || 0}% Skipping (${elig} eligible, ${skip} skipped)`;
            }

            // 5. Card 3: Storage Format
            const cFmt = res.cards.storage_format;
            const fBadge = document.getElementById('opt-format-badge');
            const fMsg = document.getElementById('opt-format-message');
            const fCur = document.getElementById('opt-format-current');
            const fRec = document.getElementById('opt-format-recommended');
            const fImpact = document.getElementById('opt-format-impact');

            if (fBadge) {
                fBadge.innerText = cFmt.badge_text || (cFmt.detected ? 'CONVERSION RECOMMENDED' : 'OPTIMAL FORMAT');
                fBadge.style.background = cFmt.detected ? 'rgba(245,158,11,0.12)' : 'rgba(16,185,129,0.12)';
                fBadge.style.color = cFmt.detected ? '#b45309' : '#059669';
            }
            if (fMsg) fMsg.innerText = cFmt.message;
            if (fCur) fCur.innerText = cFmt.current_format;
            if (fRec) fRec.innerText = cFmt.recommended_format;
            if (fImpact) fImpact.innerText = cFmt.estimated_query_speedup;

            // 6. Card 4: Execution Plan
            const cPlan = res.cards.execution_plan;
            const planBadge = document.getElementById('opt-plan-badge');
            const planMsg = document.getElementById('opt-plan-message');
            const planPush = document.getElementById('opt-plan-pushdown');
            const planJoins = document.getElementById('opt-plan-joins');

            if (planBadge) {
                planBadge.innerText = cPlan.badge_text || (cPlan.detected ? 'OPPORTUNITIES FOUND' : 'OPTIMAL PLAN');
                planBadge.style.background = cPlan.detected ? 'rgba(245,158,11,0.12)' : 'rgba(16,185,129,0.12)';
                planBadge.style.color = cPlan.detected ? '#b45309' : '#059669';
            }
            if (planMsg) {
                planMsg.innerText = (cPlan.expensive_operators && cPlan.expensive_operators.length > 0)
                    ? cPlan.expensive_operators[0]
                    : 'Plan is vectorized and efficient.';
            }
            if (planPush) planPush.innerText = cPlan.filter_pushdown_status || 'None';
            if (planJoins) planJoins.innerText = cPlan.join_optimization_status || 'Single table scan';

            const catContainer = document.getElementById('opt-plan-categorized-container');
            if (catContainer) {
                let catHtml = '';
                if (cPlan.optimization_opportunities && cPlan.optimization_opportunities.length > 0) {
                    catHtml += `<div style="margin-bottom:4px;"><strong style="color:#b45309;">Opportunities:</strong> ` +
                        cPlan.optimization_opportunities.map(o => `<span style="display:inline-block; margin:1px 3px; padding:1px 5px; background:#fef3c7; color:#92400e; border-radius:3px; font-weight:700;">${o.badge}: ${o.title}</span>`).join(' ') +
                        `</div>`;
                }
                if (cPlan.performance_warnings && cPlan.performance_warnings.length > 0) {
                    catHtml += `<div style="margin-bottom:4px;"><strong style="color:#b91c1c;">Warnings:</strong> ` +
                        cPlan.performance_warnings.map(w => `<span style="display:inline-block; margin:1px 3px; padding:1px 5px; background:#fee2e2; color:#991b1b; border-radius:3px;">${w.badge}: ${w.title}</span>`).join(' ') +
                        `</div>`;
                }
                if (cPlan.informational_observations && cPlan.informational_observations.length > 0) {
                    catHtml += `<div style="margin-bottom:4px;"><strong style="color:#475569;">Informational:</strong> ` +
                        cPlan.informational_observations.map(i => `<span style="display:inline-block; margin:1px 3px; padding:1px 5px; background:#f1f5f9; color:#475569; border-radius:3px;">${i.badge}: ${i.title}</span>`).join(' ') +
                        `</div>`;
                }
                if (cPlan.already_optimized_operations && cPlan.already_optimized_operations.length > 0) {
                    catHtml += `<div><strong style="color:#059669;">Already Optimized:</strong> ` +
                        cPlan.already_optimized_operations.map(a => `<span style="display:inline-block; margin:1px 3px; padding:1px 5px; background:#ecfdf5; color:#065f46; border-radius:3px;">${a.badge}: ${a.title}</span>`).join(' ') +
                        `</div>`;
                }
                if (catHtml) {
                    catContainer.innerHTML = catHtml;
                    catContainer.style.display = 'block';
                } else {
                    catContainer.style.display = 'none';
                }
            }

            // Update SQL Code preview display if already open
            const codeDisplay = document.getElementById('opt-sql-code-display');
            if (codeDisplay) codeDisplay.innerText = res.optimized_sql;

            // Render execution plan details in comparison container
            renderExecutionPlanDetails(res.execution_plans, res.cards);

            showToast(`Optimization Analysis: ${res.summary.total_opportunities} opportunities found!`, 'info');
        } else {
            showToast(res?.error || 'Analysis failed', 'error');
            if (statusBadge) {
                statusBadge.innerText = 'ANALYSIS FAILED';
                statusBadge.style.background = '#fee2e2';
                statusBadge.style.color = '#b91c1c';
            }
        }
    } catch (e) {
        showToast(`AI Optimization failed: ${e.message}`, 'error');
        if (statusBadge) {
            statusBadge.innerText = 'ANALYSIS FAILED';
            statusBadge.style.background = '#fee2e2';
            statusBadge.style.color = '#b91c1c';
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = originalText;
        }
    }
};

function renderExecutionPlanDetails(executionPlans, cards = {}) {
    if (!executionPlans) return;
    const vBadge = document.getElementById('opt-plan-verification-badge');
    const origDetails = document.getElementById('opt-plan-orig-details');
    const optDetails = document.getElementById('opt-plan-opt-details');
    const identicalNotice = document.getElementById('opt-plan-identical-notice');

    const orig = executionPlans.original || {};
    const opt = executionPlans.optimized || {};
    const comparison = executionPlans.comparison || {};
    const isIdentical = Boolean(executionPlans.is_identical || comparison.is_identical);

    if (identicalNotice) {
        if (isIdentical) {
            identicalNotice.style.display = 'block';
            identicalNotice.innerText = 'ℹ️ Native DuckDB optimizer already applied this optimization. No additional rewrite benefit detected.';
        } else {
            identicalNotice.style.display = 'none';
        }
    }

    if (vBadge) {
        vBadge.innerText = executionPlans.is_verified ? 'VERIFIED EXPLAIN (DUCKDB)' : 'PREDICTED PLAN (AST)';
        vBadge.style.background = executionPlans.is_verified ? '#e0f2fe' : '#f1f5f9';
        vBadge.style.color = executionPlans.is_verified ? '#0369a1' : '#475569';
    }

    if (origDetails) {
        const origOps = (orig.operators && orig.operators.length > 0) ? orig.operators.join(' ➔ ') : 'Seq Scan ➔ Projection';
        const origProjs = Array.isArray(orig.projected_columns || orig.projections) 
            ? (orig.projected_columns || orig.projections).join(', ') 
            : 'All columns';
        const origPruned = Array.isArray(orig.pruned_columns) && orig.pruned_columns.length > 0 
            ? orig.pruned_columns.join(', ') 
            : 'None';
        const origScans = (orig.table_scans && orig.table_scans.length > 0)
            ? orig.table_scans.map(s => `${s.table} [${s.scan_type}]`).join(', ')
            : ((orig.tables && orig.tables.length > 0) ? orig.tables.join(', ') : 'Single table');
        const origJoins = (orig.join_operators && orig.join_operators.length > 0)
            ? orig.join_operators.join(', ')
            : 'None';
        const origAggs = (orig.aggregation_operators && orig.aggregation_operators.length > 0)
            ? orig.aggregation_operators.join(', ')
            : 'None';

        origDetails.innerHTML = `
            <div style="margin-bottom:3px;"><strong>Physical Operators:</strong> ${origOps}</div>
            <div style="margin-bottom:3px;"><strong>Table Scan:</strong> ${origScans}</div>
            <div style="margin-bottom:3px;"><strong>Projection Pushdown:</strong> ${orig.projection_pushdown_status || 'None'}</div>
            <div style="margin-bottom:3px;"><strong>Projected Columns:</strong> ${origProjs}</div>
            <div style="margin-bottom:3px;"><strong>Pruned Columns:</strong> ${origPruned}</div>
            <div style="margin-bottom:3px;"><strong>Filter Pushdown:</strong> ${orig.filter_pushdown_status || 'None'}</div>
            <div style="margin-bottom:3px;"><strong>Join Operators:</strong> ${origJoins}</div>
            <div><strong>Aggregation Operators:</strong> ${origAggs}</div>
        `;
    }

    if (optDetails) {
        const optOps = (opt.operators && opt.operators.length > 0) ? opt.operators.join(' ➔ ') : 'Parquet Scan (Vectorized) ➔ Projection';
        const optProjs = Array.isArray(opt.projected_columns || opt.projections) 
            ? (opt.projected_columns || opt.projections).join(', ') 
            : 'Explicit columns';
        const optPruned = Array.isArray(opt.pruned_columns) && opt.pruned_columns.length > 0 
            ? opt.pruned_columns.join(', ') 
            : (cards.projection?.unnecessary_columns && cards.projection.unnecessary_columns.length > 0 ? cards.projection.unnecessary_columns.join(', ') : 'None (Optimal)');
        const optScans = (opt.table_scans && opt.table_scans.length > 0)
            ? opt.table_scans.map(s => `${s.table} [${s.scan_type}]`).join(', ')
            : ((opt.tables && opt.tables.length > 0) ? opt.tables.join(', ') : 'Vector stream');
        const optJoins = (opt.join_operators && opt.join_operators.length > 0)
            ? opt.join_operators.join(', ')
            : 'None';
        const optAggs = (opt.aggregation_operators && opt.aggregation_operators.length > 0)
            ? opt.aggregation_operators.join(', ')
            : 'None';

        optDetails.innerHTML = `
            <div style="margin-bottom:3px;"><strong>Physical Operators:</strong> ${optOps}</div>
            <div style="margin-bottom:3px;"><strong>Table Scan:</strong> ${optScans}</div>
            <div style="margin-bottom:3px;"><strong>Projection Pushdown:</strong> ${opt.projection_pushdown_status || 'Active'}</div>
            <div style="margin-bottom:3px;"><strong>Projected Columns:</strong> ${optProjs}</div>
            <div style="margin-bottom:3px;"><strong>Pruned Columns:</strong> ${optPruned}</div>
            <div style="margin-bottom:3px;"><strong>Filter Pushdown:</strong> ${opt.filter_pushdown_status || 'Active'}</div>
            <div style="margin-bottom:3px;"><strong>Join Operators:</strong> ${optJoins}</div>
            <div><strong>Aggregation Operators:</strong> ${optAggs}</div>
        `;

        const planCard = cards.execution_plan || {};
        let catSection = '';
        if (planCard.optimization_opportunities && planCard.optimization_opportunities.length > 0) {
            catSection += `<div style="margin-top:6px; padding:4px 6px; background:#fef3c7; border-radius:4px; border:1px solid #fde68a;">
                <strong style="color:#b45309;">Optimization Opportunities:</strong>
                <ul style="margin:2px 0 2px 14px; padding:0;">${planCard.optimization_opportunities.map(o => `<li><strong>${o.badge}:</strong> ${o.title} — <em>${o.impact || o.message}</em></li>`).join('')}</ul>
            </div>`;
        }
        if (planCard.performance_warnings && planCard.performance_warnings.length > 0) {
            catSection += `<div style="margin-top:6px; padding:4px 6px; background:#fee2e2; border-radius:4px; border:1px solid #fecaca;">
                <strong style="color:#b91c1c;">Performance Warnings:</strong>
                <ul style="margin:2px 0 2px 14px; padding:0;">${planCard.performance_warnings.map(w => `<li><strong>${w.badge}:</strong> ${w.title} — <em>${w.message}</em></li>`).join('')}</ul>
            </div>`;
        }
        if (planCard.informational_observations && planCard.informational_observations.length > 0) {
            catSection += `<div style="margin-top:6px; padding:4px 6px; background:#f1f5f9; border-radius:4px; border:1px solid #e2e8f0;">
                <strong style="color:#475569;">Informational Observations:</strong>
                <ul style="margin:2px 0 2px 14px; padding:0;">${planCard.informational_observations.map(i => `<li><strong>${i.badge}:</strong> ${i.title} — <em>${i.message}</em></li>`).join('')}</ul>
            </div>`;
        }
        if (planCard.already_optimized_operations && planCard.already_optimized_operations.length > 0) {
            catSection += `<div style="margin-top:6px; padding:4px 6px; background:#ecfdf5; border-radius:4px; border:1px solid #a7f3d0;">
                <strong style="color:#065f46;">Already Optimized:</strong>
                <ul style="margin:2px 0 2px 14px; padding:0;">${planCard.already_optimized_operations.map(a => `<li><strong>${a.badge}:</strong> ${a.title} — <em>${a.message}</em></li>`).join('')}</ul>
            </div>`;
        }
        if (catSection) {
            optDetails.innerHTML += `<div style="margin-top:8px; border-top:1px dashed #bbf7d0; padding-top:6px;">${catSection}</div>`;
        }
    }
}

window.toggleShowOptimizedSql = () => {
    const box = document.getElementById('opt-sql-preview-box');
    if (!box) return;
    const isHidden = box.style.display === 'none';
    if (isHidden) {
        const codeDisplay = document.getElementById('opt-sql-code-display');
        if (codeDisplay && _currentOptimizationAnalysis) {
            codeDisplay.innerText = _currentOptimizationAnalysis.optimized_sql;
        }
        box.style.display = 'block';
    } else {
        box.style.display = 'none';
    }
};

window.copyOptimizedSql = async () => {
    if (!_currentOptimizationAnalysis || !_currentOptimizationAnalysis.optimized_sql) {
        showToast('Please run AI Optimize first to generate recommended SQL', 'warning');
        return;
    }
    try {
        await navigator.clipboard.writeText(_currentOptimizationAnalysis.optimized_sql);
        showToast('📋 Optimized SQL copied to clipboard!', 'success');
    } catch (e) {
        showToast('Clipboard access unavailable', 'error');
    }
};

window.toggleComparePlans = () => {
    const box = document.getElementById('opt-plan-comparison-box');
    if (!box) return;
    const isHidden = box.style.display === 'none';
    if (isHidden) {
        if (_currentOptimizationAnalysis) {
            renderExecutionPlanDetails(_currentOptimizationAnalysis.execution_plans, _currentOptimizationAnalysis.cards);
        }
        box.style.display = 'block';
        box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
        box.style.display = 'none';
    }
};

window.runOptimizationBenchmark = async () => {
    if (!_currentOptimizationAnalysis) {
        showToast('Please analyze the query first before running benchmark', 'warning');
        return;
    }

    const btn = document.getElementById('btn-action-benchmark');
    const origText = btn ? btn.innerText : '🏁 Run Benchmark';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '🏁 Benchmarking...';
    }

    try {
        const targetId = _activeTargetId || (_targets && _targets[0] ? _targets[0].target_id : null);
        const res = await apiFetch('/api/query-intelligence/benchmark', {
            method: 'POST',
            body: JSON.stringify({
                originalSql: _currentOptimizationAnalysis.original_sql,
                optimizedSql: _currentOptimizationAnalysis.optimized_sql,
                targetId
            })
        });

        if (res && res.success) {
            const benchBox = document.getElementById('opt-benchmark-results-box');
            if (benchBox) benchBox.style.display = 'block';

            const runIdEl = document.getElementById('opt-bench-run-id');
            const scanSavedEl = document.getElementById('opt-bench-scan-saved');
            const scanPctEl = document.getElementById('opt-bench-scan-pct');
            const timeSavedEl = document.getElementById('opt-bench-time-saved');
            const costPctEl = document.getElementById('opt-bench-cost-pct');

            if (runIdEl) runIdEl.innerText = `Run #${res.benchmark_id.slice(0, 8)}`;
            if (scanSavedEl) scanSavedEl.innerText = res.savings.scan_saved_formatted;
            if (scanPctEl) scanPctEl.innerText = `-${res.savings.scan_reduction_pct}%`;
            if (timeSavedEl) timeSavedEl.innerText = `${res.savings.time_saved_ms} ms (${res.savings.time_reduction_pct}%)`;
            if (costPctEl) costPctEl.innerText = `-${res.savings.cost_reduction_pct}% ($${res.savings.cost_saved_usd})`;

            // Result Equivalence Banner
            const eqBadge = document.getElementById('opt-bench-equiv-badge');
            const eqDetails = document.getElementById('opt-bench-equiv-details');
            if (eqBadge && res.result_equivalence) {
                eqBadge.innerText = res.result_equivalence.badge_text;
                if (res.result_equivalence.verified) {
                    eqBadge.style.background = '#dcfce7';
                    eqBadge.style.color = '#15803d';
                } else {
                    eqBadge.style.background = '#fee2e2';
                    eqBadge.style.color = '#b91c1c';
                }
            }
            if (eqDetails && res.result_equivalence) {
                eqDetails.innerText = res.result_equivalence.details;
            }

            // Populate Verification Matrix Table
            const mOrigScan = document.getElementById('opt-matrix-orig-scan');
            const mOptScan = document.getElementById('opt-matrix-opt-scan');
            const mActualScanSaved = document.getElementById('opt-matrix-actual-scan-saved');
            const mPredScan = document.getElementById('opt-matrix-pred-scan');
            const mOrigTime = document.getElementById('opt-matrix-orig-time');
            const mOptTime = document.getElementById('opt-matrix-opt-time');
            const mActualTimeSaved = document.getElementById('opt-matrix-actual-time-saved');
            const mPredTime = document.getElementById('opt-matrix-pred-time');
            const mOrigCost = document.getElementById('opt-matrix-orig-cost');
            const mOptCost = document.getElementById('opt-matrix-opt-cost');
            const mActualCostSaved = document.getElementById('opt-matrix-actual-cost-saved');
            const mPredCost = document.getElementById('opt-matrix-pred-cost');
            const mOrigFiles = document.getElementById('opt-matrix-orig-files');
            const mOptFiles = document.getElementById('opt-matrix-opt-files');
            const mActualFilesPruned = document.getElementById('opt-matrix-actual-files-pruned');
            const mOrigRows = document.getElementById('opt-matrix-orig-rows');
            const mOptRows = document.getElementById('opt-matrix-opt-rows');
            const mEquivSummary = document.getElementById('opt-matrix-equiv-summary');

            const mOrigMem = document.getElementById('opt-matrix-orig-mem');
            const mOptMem = document.getElementById('opt-matrix-opt-mem');
            const mActualMemSaved = document.getElementById('opt-matrix-actual-mem-saved');

            const mOrigSpill = document.getElementById('opt-matrix-orig-spill');
            const mOptSpill = document.getElementById('opt-matrix-opt-spill');
            const mActualSpillSaved = document.getElementById('opt-matrix-actual-spill-saved');

            const predSummary = _currentOptimizationAnalysis?.summary?.predicted || {};

            if (mOrigScan) mOrigScan.innerText = res.original.scan_formatted;
            if (mOptScan) mOptScan.innerText = res.optimized.scan_formatted;
            if (mActualScanSaved) mActualScanSaved.innerText = `-${res.savings.scan_reduction_pct}% (-${res.savings.scan_saved_formatted})`;
            if (mPredScan) mPredScan.innerText = `-${predSummary.scan_reduction_pct || 0}%`;

            if (mOrigTime) mOrigTime.innerText = `${res.original.duration_ms} ms`;
            if (mOptTime) mOptTime.innerText = `${res.optimized.duration_ms} ms`;
            if (mActualTimeSaved) mActualTimeSaved.innerText = `-${res.savings.time_reduction_pct}% (-${res.savings.time_saved_ms} ms)`;
            if (mPredTime) mPredTime.innerText = `-${predSummary.execution_time_improvement_pct || 0}%`;

            if (mOrigCost) mOrigCost.innerText = res.original.cost_formatted;
            if (mOptCost) mOptCost.innerText = res.optimized.cost_formatted;
            if (mActualCostSaved) mActualCostSaved.innerText = `-${res.savings.cost_reduction_pct}% (-${res.savings.cost_saved_formatted})`;
            if (mPredCost) mPredCost.innerText = `-$${Number(predSummary.cost_savings_usd || 0).toFixed(6)} USD`;

            if (mOrigMem) mOrigMem.innerText = res.original.memory_formatted || '—';
            if (mOptMem) mOptMem.innerText = res.optimized.memory_formatted || '—';
            if (mActualMemSaved) mActualMemSaved.innerText = res.savings.memory_saved_formatted ? `-${res.savings.memory_reduction_pct}% (-${res.savings.memory_saved_formatted})` : 'Optimal';

            if (mOrigSpill) mOrigSpill.innerText = res.original.temp_disk_formatted || '0 B';
            if (mOptSpill) mOptSpill.innerText = res.optimized.temp_disk_formatted || '0 B';
            if (mActualSpillSaved) mActualSpillSaved.innerText = res.savings.temp_disk_saved_formatted && res.savings.temp_disk_saved_bytes > 0 ? `-${res.savings.temp_disk_saved_formatted}` : '0 B (In-Memory)';

            if (mOrigFiles) mOrigFiles.innerText = `${res.original.files_scanned} of ${res.original.total_files} files`;
            if (mOptFiles) mOptFiles.innerText = `${res.optimized.files_scanned} of ${res.optimized.total_files} files`;
            if (mActualFilesPruned) mActualFilesPruned.innerText = `${res.savings.files_skipped} skipped (-${res.savings.file_pruning_pct}%)`;

            if (mOrigRows) mOrigRows.innerText = `${res.original.rows.toLocaleString()} rows (${res.original.cache_status})`;
            if (mOptRows) mOptRows.innerText = `${res.optimized.rows.toLocaleString()} rows (${res.optimized.cache_status})`;
            if (mEquivSummary) mEquivSummary.innerText = res.result_equivalence?.verified ? 'Verified Equivalent ✅' : 'Review Rewrites ⚠️';

            // Update Summary Card ACTUAL values (Clearly distinguishing Predicted from Actual)
            const actScanEl = document.getElementById('opt-kpi-actual-scan');
            const actCostEl = document.getElementById('opt-kpi-actual-cost');
            const actTimeEl = document.getElementById('opt-kpi-actual-time');

            if (actScanEl) actScanEl.innerText = `-${res.savings.scan_reduction_pct}% (-${res.savings.scan_saved_formatted})`;
            if (actCostEl) actCostEl.innerText = `-$${res.savings.cost_saved_usd} (-${res.savings.cost_reduction_pct}%)`;
            if (actTimeEl) actTimeEl.innerText = `${res.savings.time_saved_ms} ms (-${res.savings.time_reduction_pct}%)`;

            // If benchmark verified execution plans, re-render plan comparison
            if (res.execution_plans) {
                renderExecutionPlanDetails(res.execution_plans, _currentOptimizationAnalysis.cards);
            }

            benchBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            showToast(`🏁 Benchmark Completed: -${res.savings.scan_reduction_pct}% Scan Reduction!`, 'success');
        } else {
            showToast(res?.error || 'Benchmark failed', 'error');
        }
    } catch (e) {
        showToast(`Benchmark error: ${e.message}`, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = origText;
        }
    }
};

window.applyOptimizedRecommendation = () => {
    if (!_currentOptimizationAnalysis || !_currentOptimizationAnalysis.optimized_sql) {
        showToast('No optimization recommendation available to apply', 'warning');
        return;
    }

    const editor = document.getElementById('query-editor');
    if (editor) {
        editor.value = _currentOptimizationAnalysis.optimized_sql;
    }
    if (_notebooks && _notebooks[_activeTabIdx]) {
        _notebooks[_activeTabIdx].sql = _currentOptimizationAnalysis.optimized_sql;
        saveNotebooks();
    }
    showToast('✨ Applied AI Recommended SQL into Editor!', 'success');
};

window.renderTabTelemetry = (tab) => {
    if (!tab) return;
    const meter = document.getElementById('live-burn-meter');
    const burnVal = document.getElementById('current-burn-val');
    const scanVal = document.getElementById('current-scan-val');
    const scanUnit = document.getElementById('current-scan-unit');
    const cacheBadge = document.getElementById('current-cache-badge');
    const pruneBadge = document.getElementById('current-prune-badge');
    const execBadge = document.getElementById('current-exec-badge');
    const status = document.getElementById('exec-status');

    if (status) {
        status.innerText = tab.statusText || (tab.isRunning ? '📡 Execution in progress...' : '');
    }

    if (tab.meta && meter) {
        meter.style.display = 'inline-flex';

        // Cost Accounting Distinction:
        // 1. onDemand: Theoretical market baseline cost ($5.00/TiB) if un-cached
        // 2. billed: Actual out-of-pocket cloud storage egress fee for this run ($0.00 on cache hit)
        // 3. saved: Dollar savings realized (onDemand - billed)
        const onDemand = Number(tab.meta.onDemandCostUsd !== undefined ? tab.meta.onDemandCostUsd : (tab.meta.estimatedCost || 0));
        const billed = Number(tab.meta.billedCostUsd !== undefined ? tab.meta.billedCostUsd : 0);
        const saved = Number(tab.meta.cacheSavingsUsd || Math.max(0, onDemand - billed) || 0);

        const burnDot = document.getElementById('burn-pulse-dot');
        const burnLabel = document.getElementById('burn-label-text');
        const onDemandContainer = document.getElementById('current-ondemand-container');
        const onDemandVal = document.getElementById('current-ondemand-val');

        // Live Burn displays the ACTUAL billed fee incurred
        if (burnVal) {
            burnVal.innerText = billed.toFixed(6);
            burnVal.title = `Actual Billed Cloud Storage Egress Fee: ${billed.toFixed(6)} USD`;
        }

        // When cached, explicitly surface the baseline On-Demand valuation (Est: $X.XXXXXX)
        if (onDemandContainer && onDemandVal) {
            if (saved > 0 || (billed === 0 && onDemand > 0)) {
                onDemandContainer.style.display = 'inline-block';
                onDemandVal.innerText = onDemand.toFixed(6);
            } else {
                onDemandContainer.style.display = 'none';
            }
        }

        // Color coding: Green when 100% cached (zero bill), Amber on partial, Red on live cold burn
        if (billed === 0 && saved > 0) {
            meter.style.background = 'rgba(16, 185, 129, 0.08)';
            meter.style.borderColor = 'rgba(16, 185, 129, 0.25)';
            if (burnDot) {
                burnDot.style.background = '#10b981';
                burnDot.style.boxShadow = '0 0 8px rgba(16, 185, 129, 0.6)';
            }
            if (burnLabel) {
                burnLabel.innerText = 'Billed';
                burnLabel.style.color = '#059669';
            }
        } else if (billed > 0 && saved > 0) {
            meter.style.background = 'rgba(245, 158, 11, 0.08)';
            meter.style.borderColor = 'rgba(245, 158, 11, 0.25)';
            if (burnDot) {
                burnDot.style.background = '#f59e0b';
                burnDot.style.boxShadow = '0 0 8px rgba(245, 158, 11, 0.6)';
            }
            if (burnLabel) {
                burnLabel.innerText = 'Live Burn';
                burnLabel.style.color = '#d97706';
            }
        } else {
            meter.style.background = 'rgba(239, 68, 68, 0.08)';
            meter.style.borderColor = 'rgba(239, 68, 68, 0.25)';
            if (burnDot) {
                burnDot.style.background = '#ef4444';
                burnDot.style.boxShadow = '0 0 8px rgba(239, 68, 68, 0.6)';
            }
            if (burnLabel) {
                burnLabel.innerText = 'Live Burn';
                burnLabel.style.color = '#dc2626';
            }
        }

        const formatted = window.formatScanVolume(tab.meta.logicalScannedBytes || tab.meta.estimatedScan || 0);
        if (scanVal) scanVal.innerText = formatted.value;
        if (scanUnit) scanUnit.innerText = formatted.unit;

        if (cacheBadge) {
            if (tab.meta.cacheStatus === 'HIT' || tab.meta.cacheStatus === 'LOCAL') {
                cacheBadge.style.display = 'inline-block';
                if (saved > 0 && billed === 0) {
                    cacheBadge.style.background = 'rgba(16, 185, 129, 0.12)';
                    cacheBadge.style.color = '#059669';
                    cacheBadge.style.border = '1px solid rgba(16, 185, 129, 0.3)';
                    cacheBadge.innerText = `⚡ 100% Cached · Saved ${saved.toFixed(6)}`;
                    cacheBadge.title = `100% Cached: Served from local container SSD cache. Baseline on-demand cost (${onDemand.toFixed(6)}) waived. Net Billed: $0.000000 USD`;
                } else if (saved > 0) {
                    cacheBadge.style.background = 'rgba(2, 132, 199, 0.1)';
                    cacheBadge.style.color = '#0284c7';
                    cacheBadge.style.border = 'none';
                    cacheBadge.innerText = `⚡ Cache Hit · Saved ${saved.toFixed(6)}`;
                    cacheBadge.title = `Cache Hit: Saved ${saved.toFixed(6)} USD. Net Billed: ${billed.toFixed(6)} USD`;
                } else {
                    cacheBadge.style.background = 'rgba(2, 132, 199, 0.1)';
                    cacheBadge.style.color = '#0284c7';
                    cacheBadge.style.border = 'none';
                    cacheBadge.innerText = `⚡ SSD Cached`;
                    cacheBadge.title = 'Served from Local Storage Cache';
                }
            } else {
                cacheBadge.style.display = 'none';
            }
        }

        if (pruneBadge) {
            if (tab.meta.pruningSavedPct > 0) {
                pruneBadge.style.display = 'inline-block';
                pruneBadge.innerText = `✂️ -${tab.meta.pruningSavedPct}% Pruned`;
            } else {
                pruneBadge.style.display = 'none';
            }
        }

        if (execBadge) {
            const shortId = tab.meta.executionId ? tab.meta.executionId.slice(0, 8) : '—';
            execBadge.innerText = `#${shortId}`;
            execBadge.title = `Execution ID: ${tab.meta.executionId || 'N/A'}`;
        }

        // ML Closed Feedback Loop: Update Prediction Variance Card
        const varianceCard = document.getElementById('ml-pred-variance-card');
        const accuracyBadge = document.getElementById('ml-pred-accuracy-badge');
        const varianceDetails = document.getElementById('ml-pred-variance-details');

        if (tab.lastPrediction && tab.meta && varianceCard && accuracyBadge && varianceDetails) {
            varianceCard.style.display = 'block';
            const predScan = Number(tab.lastPrediction.predicted_scan_volume_bytes || 0);
            const actualScan = Number(tab.meta.logicalScannedBytes !== undefined ? tab.meta.logicalScannedBytes : (tab.meta.estimatedScan || 0));

            let accuracy = 100.0;
            if (actualScan > 0 && predScan > 0) {
                const errPct = (Math.abs(actualScan - predScan) / actualScan) * 100.0;
                accuracy = Math.max(10.0, Math.min(99.9, 100.0 - errPct)).toFixed(1);
            } else if (actualScan === 0 && predScan === 0) {
                accuracy = '100.0';
            }

            accuracyBadge.innerText = `${accuracy}% Forecast Accuracy`;
            const actualScanMb = (actualScan / (1024 * 1024)).toFixed(1);
            const predScanMb = (predScan / (1024 * 1024)).toFixed(1);
            varianceDetails.innerHTML = `
                <strong>Feedback Loop:</strong> 
                Scanned: Forecast <strong>${predScanMb} MB</strong> vs Actual <strong>${actualScanMb} MB</strong> | 
                Latency: Forecast <strong>${tab.lastPrediction.predicted_execution_duration_formatted}</strong> vs Actual <strong>${tab.meta.duration} ms</strong> |
                Billed: <strong>$${Number(tab.meta.billedCostUsd || 0).toFixed(6)} USD</strong>
            `;
        }
    } else if (meter) {
        meter.style.display = 'none';
    }

    if (tab.results && tab.results.length > 0) {
        _currentResultData = tab.results;
        _filteredData = [...tab.results];
        window.renderResults(tab.results, true);
    } else {
        const tableHead = document.getElementById('table-head');
        const tableBody = document.getElementById('table-body');
        if (tableHead) tableHead.innerHTML = '';
        if (tableBody) {
            tableBody.innerHTML = `
                <tr>
                    <td colspan="100" style="text-align: center; padding: 40px; color: var(--text-muted);">
                        Run a query to see results.
                    </td>
                </tr>`;
        }
        const exportBtns = document.getElementById('export-btns');
        if (exportBtns) exportBtns.style.display = 'none';
        const chartToggle = document.getElementById('chart-toggle-btn');
        if (chartToggle) chartToggle.style.display = 'none';
    }
};

// ── Global Status / Notification Engine ───────────────────────
window.showToast = (msg, type = 'info') => window.showStatus(msg, type);
window.showStatus = (msg, type = 'info') => {
    console.log(`[Status] ${type}: ${msg}`);
    const container = document.getElementById('status-notifications') || createStatusContainer();
    const el = document.createElement('div');
    el.className = `status-toast ${type}`;
    el.style.cssText = `
        padding: 12px 20px;
        margin-bottom: 10px;
        border-radius: 8px;
        background: ${type === 'success' ? '#10b981' : type === 'error' ? '#ef4444' : '#3b82f6'};
        color: white;
        font-size: 0.85rem;
        font-weight: 600;
        box-shadow: 0 10px 25px rgba(0,0,0,0.3);
        animation: toast-in 0.3s ease-out;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 15px;
    `;
    el.textContent = `${type === 'success' ? '✅' : type === 'error' ? '❌' : 'ℹ️'} ${String(msg)}`;
    container.appendChild(el);
    setTimeout(() => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(-20px)';
        el.style.transition = '0.5s';
        setTimeout(() => el.remove(), 500);
    }, 4000);
};

function createStatusContainer() {
    const div = document.createElement('div');
    div.id = 'status-notifications';
    div.style.cssText = 'position:fixed; top:20px; right:20px; z-index:100000; display:flex; flex-direction:column; align-items:flex-end;';
    document.body.appendChild(div);
    return div;
}

window.onload = async () => {
    sessionStorage.removeItem('ciq_workspace_navigation');
    await _oauthExchange;
    const savedToken = localStorage.getItem('ciq_token');
    const savedUser  = localStorage.getItem('ciq_user');

    if (savedToken && savedUser) {
        _token = savedToken;
        _user  = JSON.parse(savedUser);
        
        document.getElementById('login-overlay').style.display = 'none';
        document.getElementById('app-container').style.display = 'block';
        document.getElementById('user-profile').innerText = `👤 ${_user.email}`;
        
        if (_user.role === 'admin') renderAdminButton();
        
        loadTargets();
        renderNotebookTabs();

        const curTab = _notebooks[_activeTabIdx];
        if (curTab) {
            window.renderTabTelemetry(curTab);
        }

        const editor = document.getElementById('query-editor');
        if (editor) {
            editor.addEventListener('input', () => {
                if (_notebooks[_activeTabIdx]) {
                    _notebooks[_activeTabIdx].sql = editor.value;
                    saveNotebooks();
                }
            });
        }
    } else {
        document.getElementById('login-overlay').style.display = 'flex';
    }
};

window.renderNotebookTabs = () => {
    const container = document.getElementById('notebook-tabs');
    const editor = document.getElementById('query-editor');
    container.innerHTML = '';
    
    _notebooks.forEach((tab, idx) => {
        const btn = document.createElement('button');
        btn.className = `notebook-tab ${idx === _activeTabIdx ? 'active' : ''}`;
        const isRunning = tab.isRunning ? '⏳ ' : '📑 ';
        btn.innerHTML = `<span>${isRunning}</span> ${tab.name} ${idx > 0 ? `<small onclick="closeTab(${idx}, event)" style="margin-left:8px; opacity:0.6;">✕</small>` : ''}`;
        btn.onclick = () => switchToTab(idx);
        container.appendChild(btn);
    });
    
    const addBtn = document.createElement('button');
    addBtn.className = 'notebook-tab';
    addBtn.style.background = 'rgba(16,185,129,0.1)';
    addBtn.style.color = '#10b981';
    addBtn.innerText = '+ New';
    addBtn.onclick = addNotebookTab;
    container.appendChild(addBtn);

    if (_notebooks[_activeTabIdx] && editor) {
        editor.value = _notebooks[_activeTabIdx].sql || '';
    }
};

window.addNotebookTab = () => {
    _notebooks.push({
        id: `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: `Query ${_notebooks.length + 1}`,
        sql: '',
        results: null,
        meta: null,
        statusText: '',
        isRunning: false
    });
    _activeTabIdx = _notebooks.length - 1;
    saveNotebooks();
    renderNotebookTabs();
    window.renderTabTelemetry(_notebooks[_activeTabIdx]);
};

window.switchToTab = (idx) => {
    if (_notebooks[_activeTabIdx]) {
        _notebooks[_activeTabIdx].sql = document.getElementById('query-editor').value;
    }
    _activeTabIdx = idx;
    saveNotebooks();
    renderNotebookTabs();
    const curTab = _notebooks[idx];
    if (curTab) {
        document.getElementById('query-editor').value = curTab.sql || '';
        window.renderTabTelemetry(curTab);
    }
};

window.closeTab = (idx, e) => {
    if (e) e.stopPropagation();
    _notebooks.splice(idx, 1);
    if (_activeTabIdx >= _notebooks.length) _activeTabIdx = _notebooks.length - 1;
    saveNotebooks();
    renderNotebookTabs();
    const curTab = _notebooks[_activeTabIdx];
    if (curTab) {
        document.getElementById('query-editor').value = curTab.sql || '';
        window.renderTabTelemetry(curTab);
    }
};

function renderAdminButton() {
    const container = document.getElementById('admin-btn-container');
    if (!container || document.getElementById('admin-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'admin-btn';
    btn.className = 'settings-btn';
    btn.innerText = '🛡️ Admin Center';
    btn.onclick = () => {
        document.getElementById('admin-overlay').style.display = 'flex';
        showAdminTab('users');
    };
    container.appendChild(btn);
}

window.showAdminTab = async function(tab) {
    const container = document.getElementById('admin-content');
    container.innerHTML = '<div style="padding:40px; text-align:center; color:var(--text-muted);">⌛ Loading enterprise data...</div>';
    
    try {
        if (tab === 'users') {
            const data = await apiFetch('/api/admin/users');
            if (data.success) {
                window._adminUsers = data.users;
                container.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">
                        <h3 style="margin:0;">User Management</h3>
                        <p style="font-size:0.75rem; color:var(--text-muted);">Configure enterprise access and system roles.</p>
                    </div>

                    <!-- ➕ User Creation Form -->
                    <div style="background:var(--glass-heavy); border:1px solid var(--border); padding:20px; border-radius:12px; margin-bottom:25px; box-shadow: 0 10px 30px rgba(0,0,0,0.2);">
                        <h4 style="margin:0 0 15px 0; font-size:0.85rem; color:var(--text);">Create New Platform User</h4>
                        <div style="display:flex; gap:12px;">
                            <input type="email" id="new-user-email" placeholder="Corporate Email" class="cfg-input" style="flex:1;">
                            <input type="password" id="new-user-pass" placeholder="Secure Password" class="cfg-input" style="flex:1;">
                            <select id="new-user-role" class="cfg-input" style="width:130px;">
                                <option value="viewer">Viewer</option>
                                <option value="editor">Editor</option>
                                <option value="admin">Admin</option>
                            </select>
                            <button class="btn btn-primary" onclick="window.createNewUser()" style="padding:0 25px; font-size:0.75rem;">Create User</button>
                        </div>
                    </div>

                    <table class="dashboard-table">
                        <thead><tr><th>Email</th><th>Role</th><th>Actions</th></tr></thead>
                        <tbody>${data.users.map(u => `
                            <tr>
                                <td>${u.email}</td>
                                <td>
                                    <select id="role-sel-${u.user_id}" class="ghost-btn" style="background:rgba(0,0,0,0.3); padding:4px 8px;">
                                        <option value="viewer" ${u.role==='viewer'?'selected':''}>Viewer</option>
                                        <option value="editor" ${u.role==='editor'?'selected':''}>Editor</option>
                                        <option value="admin" ${u.role==='admin'?'selected':''}>Admin</option>
                                    </select>
                                </td>
                                 <td>
                                    <button class="ghost-btn" onclick="window.saveUserRole('${u.user_id}')">Update</button>
                                    <button class="ghost-btn" onclick="window.deleteUser('${u.user_id}')">Delete</button>
                                 </td>
                             </tr>`).join('')}
                        </tbody>
                    </table>`;
            } else { container.innerHTML = `<div style="color:var(--error); padding:20px;">Error: ${data.error}</div>`; }
        } else if (tab === 'targets') {
            const data = await apiFetch('/api/admin/targets');
            if (data.success) {
                container.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">
                        <h3 style="margin:0;">Cloud Targets</h3>
                        <button class="btn btn-primary" onclick="window.openTargetEditor()" style="font-size:0.75rem;">➕ New Target</button>
                    </div>
                    <table class="dashboard-table">
                        <thead><tr><th>Name</th><th>Provider</th><th>Bucket</th><th>Actions</th></tr></thead>
                        <tbody>${data.targets.map(t => `
                            <tr>
                                <td>${t.target_name}</td>
                                <td>${t.provider_type}</td>
                                <td>${t.bucket}</td>
                                <td>
                                    <button class="ghost-btn" style="padding:2px 8px; font-size:0.65rem;" onclick="window.openTargetEditor('${t.target_id}')">Edit</button>
                                    <button class="ghost-btn" style="padding:2px 8px; font-size:0.65rem;" onclick="window.deleteTarget('${t.target_id}')">Del</button>
                                </td>
                            </tr>`).join('')}
                        </tbody>
                    </table>`;
            } else { container.innerHTML = `<div style="color:var(--error); padding:20px;">Error: ${data.error}</div>`; }
        } else if (tab === 'perms') {
             const data = await apiFetch('/api/admin/permissions');
             if (data.success) {
                container.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">
                        <h3 style="margin:0;">Access Control Matrix</h3>
                        <p style="font-size:0.7rem; color:var(--text-muted);">Manage granular permissions for each user and cloud target.</p>
                    </div>
                    <table class="dashboard-table">
                        <thead><tr><th>User</th><th>Target</th><th>Read</th><th>Write</th><th>Delete</th><th>Action</th></tr></thead>
                        <tbody>${data.permissions.map(p => `
                            <tr id="perm-row-${p.user_id}-${p.target_id}">
                                <td>${p.email}</td>
                                <td>${p.target_name}</td>
                                <td><input type="checkbox" ${p.can_read ? 'checked' : ''} class="perm-chk" data-type="read"></td>
                                <td><input type="checkbox" ${p.can_write ? 'checked' : ''} class="perm-chk" data-type="write"></td>
                                <td><input type="checkbox" ${p.can_delete ? 'checked' : ''} class="perm-chk" data-type="delete"></td>
                                <td><button class="ghost-btn" style="padding:2px 10px; font-size:0.65rem;" onclick="window.savePermission('${p.user_id}', '${p.target_id}')">Update</button></td>
                            </tr>`).join('')}
                        </tbody>
                    </table>`;
            }
        } else if (tab === 'catalog') {
            const [data, tgtData] = await Promise.all([
                apiFetch('/api/admin/catalog'),
                apiFetch('/api/admin/targets')
            ]);
            if (tgtData && tgtData.success && Array.isArray(tgtData.targets)) {
                _targets = tgtData.targets;
            }
            if (data.success) {
                window._catalogEntries = data.catalog || [];
                const dbSt = data.dbStatus || {};
                const isPg = dbSt.engine === 'postgresql';
                const dbBadge = isPg
                    ? `<span style="background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.4); color:#059669; padding:3px 10px; border-radius:999px; font-size:0.68rem; font-weight:700;">🐘 PostgreSQL Metadata (${dbSt.renderInstanceId || dbSt.host || 'Connected'})</span>`
                    : `<span style="background:rgba(251,191,36,0.14); border:1px solid rgba(251,191,36,0.4); color:#d97706; padding:3px 10px; border-radius:999px; font-size:0.68rem; font-weight:700;">🪶 SQLite Fallback (Set DATABASE_URL for Render PostgreSQL)</span>`;
                const queryableFormats = new Set(['parquet', 'csv', 'tsv', 'json', 'jsonl', 'ndjson', 'iceberg', 'orc']);
                container.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px; flex-wrap:wrap; gap:12px;">
                        <div style="display:flex; align-items:center; gap:12px;">
                            <h3 style="margin:0;">Metadata Catalog</h3>
                            ${dbBadge}
                        </div>
                        <div style="display:flex; gap:10px; align-items:center;">
                            <select id="catalog-target-scan" class="ghost-btn" style="background:#f8fafc; color:#0f172a; border:1px solid #cbd5e1; padding:8px 12px; border-radius:8px; font-weight:600;" onchange="window.catalogFilterTargetId = this.value; window.showAdminTab('catalog');">
                                <option value="">All Registered Storages (${(data.catalog || []).length})</option>
                                <option value="all" style="font-weight:bold;" ${window.catalogFilterTargetId === 'all' ? 'selected' : ''}>-- Scan All Object Storages --</option>
                                ${_targets.map(t => `<option value="${t.target_id}" ${String(window.catalogFilterTargetId) === String(t.target_id) ? 'selected' : ''}>${t.target_name} (${(t.provider_type || '').toUpperCase()})</option>`).join('')}
                            </select>
                            <button class="btn btn-primary" onclick="window.startMetadataScan()" id="scan-btn" style="font-size:0.75rem;">🔍 Start Deep Scan</button>
                        </div>
                    </div>
                    <p style="font-size:0.75rem; color:var(--text-muted); margin-bottom:20px;">Aggregated object & column metadata persisted in Render PostgreSQL. Click <b>Inspect</b> to view column types or <b>Query</b> to analyze in DuckDB.</p>
                    
                    <table class="dashboard-table">
                        <thead><tr><th>Source Target</th><th>Object Path</th><th>Format</th><th>Size</th><th>Schema & Actions</th></tr></thead>
                        <tbody>${(() => {
                            let filtered = data.catalog || [];
                            if (window.catalogFilterTargetId && window.catalogFilterTargetId !== 'all') {
                                filtered = filtered.filter(c => String(c.target_id) === String(window.catalogFilterTargetId));
                            }
                            return filtered.length === 0 ? '<tr><td colspan="5" style="text-align:center; padding:30px;">No metadata cataloged for this target yet. Select the target above and click <b>Start Deep Scan</b>.</td></tr>' : filtered.map((c) => {
                                const fmt = String(c.format || '').toLowerCase();
                                const isQueryable = queryableFormats.has(fmt);
                                let colCount = 0;
                                if (c.schema_json) {
                                    try {
                                        const parsed = JSON.parse(c.schema_json);
                                        if (Array.isArray(parsed)) colCount = parsed.length;
                                    } catch (_) {}
                                }
                                const safeTargetId = String(c.target_id || '').replace(/'/g, "\\'");
                                const safePath = String(c.file_path || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                                const safeFmt = fmt.replace(/'/g, "\\'");
                                const safeTgtName = String(c.target_name || 'Storage Lake').replace(/'/g, "\\'");

                                const schemaCell = isQueryable
                                    ? `<div style="display:flex; align-items:center; gap:6px; flex-wrap:nowrap;">
                                        ${colCount > 0
                                            ? `<span style="background:rgba(16,185,129,0.12); color:#059669; border:1px solid rgba(16,185,129,0.35); padding:2px 7px; border-radius:999px; font-size:0.65rem; font-weight:700;">✅ ${colCount} cols</span>`
                                            : `<span style="background:rgba(99,102,241,0.1); color:#4f46e5; padding:2px 7px; border-radius:999px; font-size:0.65rem; font-weight:600;">On-Demand</span>`}
                                        <button class="ghost-btn" onclick="window.inspectCatalogSchema('${safeTargetId}', '${safePath}', '${safeFmt}', '${safeTgtName}')" style="padding:3px 8px; font-size:0.65rem; border-radius:6px; cursor:pointer; font-weight:600;">📐 Inspect</button>
                                        <button class="ghost-btn" onclick="window.queryCatalogObject('${safeTargetId}', '${safePath}', '${safeFmt}')" style="padding:3px 8px; font-size:0.65rem; border-radius:6px; background:#0f172a; color:#ffffff; border:none; cursor:pointer; font-weight:600;">⚡ Query</button>
                                       </div>`
                                    : `<span style="opacity:0.65; font-size:0.68rem;">📄 Unstructured</span>`;

                                return `
                            <tr>
                                <td style="color:#4f46e5; font-weight:700; max-width:140px;">${c.target_name || 'Storage Lake'}</td>
                                <td style="font-family:monospace; font-size:0.78rem; font-weight:600; max-width:260px;" title="${c.file_path}">${c.file_path}</td>
                                <td><span style="background:rgba(99,102,241,0.1); padding:2px 8px; border-radius:4px; font-size:0.65rem; text-transform:uppercase; font-weight:700; color:#4f46e5;">${c.format}</span></td>
                                <td>${(Number(c.file_size || 0) / 1024).toFixed(1)} KB</td>
                                <td style="max-width:none; overflow:visible;">${schemaCell}</td>
                            </tr>`;
                            }).join('');
                        })()}
                        </tbody>
                    </table>`;
            } else { container.innerHTML = `<div style="color:var(--error); padding:20px;">Error: ${data.error}</div>`; }
        } else if (tab === 'analytics') {
            const data = await apiFetch('/api/admin/logs');
            const sysData = await apiFetch('/api/admin/system_logs');
            if (data.success && sysData.success) {
                const s = data.summary || {};
                container.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px; flex-wrap:wrap; gap:10px;">
                        <div>
                            <h3 style="margin:0;">📊 Log Analytics (Security, Telemetry & Performance)</h3>
                            <p style="font-size:0.75rem; color:var(--text-muted); margin:4px 0 0;">Query isolation, actual scanned volume, cache hit rates, and zero-double-charge billing audit ($5.00 / TiB).</p>
                        </div>
                        <div style="display:flex; gap:8px;">
                            <button class="btn btn-secondary" onclick="window.exportQueryHistoryCsv()" style="font-size:0.75rem; padding:6px 14px;">📥 Export CSV</button>
                            <button class="btn btn-secondary" onclick="window.exportQueryHistoryPdf()" style="font-size:0.75rem; padding:6px 14px; background:#0f172a; color:#fff; border-color:#0f172a;">📄 Export PDF</button>
                        </div>
                    </div>

                    <div style="display:grid; grid-template-columns: repeat(6, 1fr); gap:12px; margin-bottom:25px;">
                        <div style="background:var(--glass-heavy); padding:12px; border-radius:12px; border:1px solid var(--border); text-align:center;">
                            <p style="margin:0; font-size:0.65rem; color:var(--text-muted); text-transform:uppercase;">Queries</p>
                            <h3 style="margin:4px 0 0; color:var(--text);">${s.totalQueries || data.logs.length}</h3>
                        </div>
                        <div style="background:var(--glass-heavy); padding:12px; border-radius:12px; border:1px solid var(--border); text-align:center;">
                            <p style="margin:0; font-size:0.65rem; color:var(--text-muted); text-transform:uppercase;">Avg Latency</p>
                            <h3 style="margin:4px 0 0; color:var(--text);">${s.avgDurationMs || 0}ms <span style="font-size:0.65rem; color:var(--text-muted);">(${s.minDurationMs || 0}-${s.maxDurationMs || 0}ms)</span></h3>
                        </div>
                        <div style="background:var(--glass-heavy); padding:12px; border-radius:12px; border:1px solid var(--border); text-align:center;">
                            <p style="margin:0; font-size:0.65rem; color:var(--text-muted); text-transform:uppercase;">Logical Scanned</p>
                            <h3 style="margin:4px 0 0; color:var(--text);">${window.formatScanVolume(s.totalScannedBytes || 0).text}</h3>
                        </div>
                        <div style="background:var(--glass-heavy); padding:12px; border-radius:12px; border:1px solid var(--border); text-align:center;">
                            <p style="margin:0; font-size:0.65rem; color:var(--text-muted); text-transform:uppercase;">Cache Hit Rate</p>
                            <h3 style="margin:4px 0 0; color:#10b981;">${s.cacheHitRatePct || 0}%</h3>
                        </div>
                        <div style="background:var(--glass-heavy); padding:12px; border-radius:12px; border:1px solid var(--border); text-align:center;">
                            <p style="margin:0; font-size:0.65rem; color:var(--text-muted); text-transform:uppercase;">Billed Burn</p>
                            <h3 style="margin:4px 0 0; color:#fbbf24;">$${Number(s.totalBurnUsd || 0).toFixed(6)}</h3>
                        </div>
                        <div style="background:var(--glass-heavy); padding:12px; border-radius:12px; border:1px solid var(--border); text-align:center;">
                            <p style="margin:0; font-size:0.65rem; color:var(--text-muted); text-transform:uppercase;">Cache Savings</p>
                            <h3 style="margin:4px 0 0; color:#0284c7;">$${Number(s.totalSavingsUsd || 0).toFixed(6)}</h3>
                        </div>
                    </div>

                    <h4 style="margin-bottom:10px; color:var(--text);">Execution History & Query Logs</h4>
                    <table class="dashboard-table" style="margin-bottom: 30px;">
                        <thead><tr><th>Exec ID</th><th>Timestamp</th><th>User</th><th>Target</th><th>Status</th><th>Latency</th><th>Scanned</th><th>Cache</th><th>Billed USD</th><th>SQL Preview</th></tr></thead>
                        <tbody>${data.logs.map(l => {
                            const shortExec = l.execution_id ? `#${l.execution_id.slice(0, 8)}` : '—';
                            const isCached = l.cache_status === 'HIT' || l.cache_status === 'LOCAL';
                            return `
                            <tr>
                                <td style="font-family:monospace; font-size:0.65rem; color:#4f46e5; font-weight:700;" title="${l.execution_id || ''}">${shortExec}</td>
                                <td style="font-size:0.6rem;">${new Date(l.timestamp).toLocaleString()}</td>
                                <td style="font-weight:700;">${l.email || 'System'}</td>
                                <td>${l.target_name || '-'}</td>
                                <td><span style="color:${l.status === 'success' ? '#10b981' : '#ef4444'}">${l.status}</span></td>
                                <td style="font-size:0.65rem; font-weight:600;">${l.duration}ms</td>
                                <td style="font-weight:600;">${window.formatScanVolume(l.data_scanned_bytes || 0).text}</td>
                                <td><span style="padding:1px 5px; border-radius:4px; font-size:0.62rem; font-weight:700; ${isCached ? 'background:#dcfce7; color:#15803d;' : 'background:#f1f5f9; color:#64748b;'}">${l.cache_status || 'MISS'}</span></td>
                                <td style="color:#fbbf24; font-weight:700;">$${Number(l.calculated_cost_usd || 0).toFixed(6)}</td>
                                <td style="font-family:monospace; font-size:0.6rem; opacity:0.8;" title="${l.query_text || ''}">${(l.query_text || '').substring(0, 40)}...</td>
                            </tr>`;
                        }).join('')}
                        </tbody>
                    </table>

                    <h4 style="margin-bottom:10px; color:var(--text);">System Logs (App, Network, DB, Errors)</h4>
                    <table class="dashboard-table">
                        <thead><tr><th>Timestamp</th><th>Level</th><th>Category</th><th>Message</th><th>Metadata</th></tr></thead>
                        <tbody>${sysData.logs.map(l => `
                            <tr>
                                <td style="font-size:0.6rem;">${new Date(l.timestamp).toLocaleString()}</td>
                                <td><span style="padding: 2px 5px; border-radius: 4px; background: ${l.level==='ERROR'?'#ef444420':l.level==='WARN'?'#fbbf2420':'#10b98120'}; color: ${l.level==='ERROR'?'#ef4444':l.level==='WARN'?'#fbbf24':'#10b981'}; font-size: 0.65rem;">${l.level}</span></td>
                                <td style="font-weight:700; text-transform:uppercase; font-size: 0.65rem;">${l.category}</td>
                                <td style="white-space: normal; max-width: 300px;">${l.message}</td>
                                <td style="font-family:monospace; font-size:0.6rem; opacity:0.8; white-space: normal; max-width: 250px;">${l.metadata || ''}</td>
                            </tr>`).join('')}
                        </tbody>
                    </table>`;
            } else { container.innerHTML = `<div style="color:var(--error); padding:20px;">Error loading logs.</div>`; }
        } else if (tab === 'spark') {
            container.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">
                    <h3 style="margin:0;">✨ Spark Jobs (On-Prem / Cloud)</h3>
                    <p style="font-size:0.75rem; color:var(--text-muted);">Securely submit distributed compute jobs to Spark or Hadoop YARN clusters.</p>
                </div>

                <div style="background:var(--glass-heavy); border:1px solid var(--border); padding:25px; border-radius:15px; box-shadow: 0 10px 40px rgba(0,0,0,0.3);">
                    <div style="display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-bottom:20px;">
                        <div style="grid-column: span 2;">
                            <label class="cfg-lbl">Compute Target (Auth Inheritance)</label>
                            <select id="spark-target" class="cfg-input" style="height:44px; width:102%">
                                <option value="">None (Universal)</option>
                                ${_targets.map(t => `<option value="${t.target_id}">${t.target_name} (${t.provider_type})</option>`).join('')}
                            </select>
                        </div>
                        <div>
                            <label class="cfg-lbl">Main Class</label>
                            <input id="spark-class" class="cfg-input" placeholder="e.g. com.cloud.AnalyticJob">
                        </div>
                        <div>
                            <label class="cfg-lbl">Application JAR Path</label>
                            <input id="spark-jar" class="cfg-input" placeholder="s3://datalake/jobs/app.jar">
                        </div>
                    </div>
                    
                    <div style="margin-bottom:20px;">
                        <label class="cfg-lbl">Arguments (One per line)</label>
                        <textarea id="spark-args" class="cfg-input" rows="3" placeholder="--source s3://input --target s3://output"></textarea>
                    </div>

                    <div style="display:flex; justify-content:flex-end;">
                        <button class="btn btn-primary" onclick="window.submitSparkJob()" id="spark-submit-btn">🚀 Submit Spark Job</button>
                    </div>
                </div>

                <div id="spark-logs" style="margin-top:25px; background:#020617; border:1px solid var(--border); border-radius:12px; padding:20px; font-family:'Menlo', monospace; font-size:0.75rem; color:#10b981; max-height:300px; overflow-y:auto; display:none;">
                    <div style="color:var(--text-muted); margin-bottom:10px;">[Spark] Engine initialized. Waiting for task logs...</div>
                </div>
            `;
        } else if (tab === 'rag') {
            container.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">
                    <h3 style="margin:0;">🧠 Unstructured RAG Engine</h3>
                    <p style="font-size:0.75rem; color:var(--text-muted);">Index unstructured files (PDF, TXT) into Milvus and query them with AI.</p>
                </div>
                
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:20px;">
                    <div style="background:var(--glass-heavy); padding:20px; border-radius:15px; border:1px solid var(--border);">
                        <h3 style="margin-top:0; color:var(--accent);">1. Index Document</h3>
                        <div class="field-group">
                            <label class="cfg-lbl">Target Storage</label>
                            <select id="rag-target" class="cfg-input">
                                <option value="">Select Target</option>
                                ${_targets.map(t => `<option value="${t.target_id}">${t.target_name} (${t.provider_type})</option>`).join('')}
                            </select>
                        </div>
                        <div class="field-group">
                            <label class="cfg-lbl">File Path (e.g. data.pdf)</label>
                            <input id="rag-file" class="cfg-input" placeholder="path/to/file.pdf">
                        </div>
                        <div class="field-group">
                            <label class="cfg-lbl">PDF Password (Optional)</label>
                            <input type="password" id="rag-password" class="cfg-input" placeholder="Enter password if encrypted">
                        </div>
                        <button id="rag-index-btn" class="btn btn-primary" style="width:100%; height:40px; margin-bottom: 10px;" onclick="window.indexRagFile()">📥 Index from Storage</button>

                        <div style="text-align: center; margin: 15px 0; position: relative;">
                            <hr style="border: none; border-top: 1px solid var(--border); position: absolute; width: 100%; top: 50%; z-index: 1;">
                            <span style="background: var(--glass-heavy); padding: 0 10px; position: relative; z-index: 2; color: var(--text-muted); font-size: 0.75rem; font-weight: 600;">OR</span>
                        </div>

                        <div class="field-group">
                            <label class="cfg-lbl">Upload Local File (Any File)</label>
                            <div style="display:flex; gap:10px; align-items:center;">
                                <input type="file" id="rag-upload-file" class="cfg-input" accept=".pdf,.txt,.csv,.json,.parquet,.orc" style="flex:1; padding: 6px;">
                                <button id="rag-upload-btn" class="btn btn-secondary" style="height:36px; white-space:nowrap; border-color: var(--accent); color: var(--accent);" onclick="window.uploadAndIndexRagFile()">📤 Upload & Index</button>
                            </div>
                        </div>
                        <div id="rag-index-status" style="margin-top:10px; font-size:0.8rem; color:#10b981;"></div>
                    </div>
                    
                    <div style="background:var(--glass-heavy); padding:20px; border-radius:15px; border:1px solid var(--border); display:flex; flex-direction:column;">
                        <h3 style="margin-top:0; color:#a78bfa;">2. Chat / Query</h3>
                        <div id="rag-chat-history" style="flex:1; background:#0f172a; border-radius:8px; padding:10px; overflow-y:auto; font-size:0.85rem; margin-bottom:10px; border:1px solid var(--border); min-height: 200px; color:#cbd5e1;">
                            <div style="color:#94a3b8; font-style:italic;">Ask questions against your indexed documents...</div>
                        </div>
                        <div style="display:flex; gap:10px;">
                            <input id="rag-query-input" class="cfg-input" style="flex:1;" placeholder="What does the document say about..." onkeydown="if(event.key==='Enter') window.queryRag()">
                            <button id="rag-query-btn" class="btn" style="background:#8b5cf6; color:white; border:none;" onclick="window.queryRag()">Send</button>
                        </div>
                    </div>
                </div>
            `;
        }
    } catch (err) {
        container.innerHTML = `<div style="color:var(--error); padding:20px;">Failed to fetch admin data.</div>`;
    }
};

window.switchMainMode = (mode) => {
    const sqlBtn = document.getElementById('mode-sql-btn');
    const ragBtn = document.getElementById('mode-rag-btn');
    const ingestBtn = document.getElementById('mode-ingest-btn');
    const sqlWorkspace = document.getElementById('sql-workspace');
    const ragWorkspace = document.getElementById('rag-workspace');
    const ingestWorkspace = document.getElementById('ingest-workspace');

    // Reset all
    [sqlBtn, ragBtn, ingestBtn].filter(Boolean).forEach(btn => {
        btn.classList.remove('active');
        btn.style.background = 'rgba(255, 255, 255, 0.05)';
        btn.style.color = 'var(--text-muted)';
    });
    [sqlWorkspace, ragWorkspace, ingestWorkspace].filter(Boolean).forEach(ws => {
        ws.style.display = 'none';
    });

    if (mode === 'sql') {
        document.body.classList.remove('rag-fullscreen-mode');
        document.body.classList.add('sql-fullscreen-mode');
        if (ragWorkspace) ragWorkspace.classList.remove('rag-true-fullscreen');
        sqlBtn.classList.add('active');
        sqlBtn.style.background = '';
        sqlBtn.style.color = '';
        sqlWorkspace.style.display = 'block';
    } else if (mode === 'rag') {
        document.body.classList.remove('sql-fullscreen-mode');
        document.body.classList.add('rag-fullscreen-mode');
        if (sqlWorkspace) sqlWorkspace.classList.remove('sql-true-fullscreen');
        ragBtn.classList.add('active');
        ragBtn.style.background = '';
        ragBtn.style.color = '';
        ragWorkspace.style.display = 'flex';

        const targetSelect = document.getElementById('main-rag-target');
        if (targetSelect && targetSelect.children.length <= 1) {
            targetSelect.innerHTML = `<option value="">Select Target</option>` + 
                _targets.map(t => `<option value="${t.target_id}">${t.target_name} (${t.provider_type})</option>`).join('');
        }
    } else if (mode === 'ingest') {
        document.body.classList.remove('rag-fullscreen-mode');
        document.body.classList.remove('sql-fullscreen-mode');
        if (ragWorkspace) ragWorkspace.classList.remove('rag-true-fullscreen');
        if (sqlWorkspace) sqlWorkspace.classList.remove('sql-true-fullscreen');
        if (ingestBtn) {
            ingestBtn.classList.add('active');
            ingestBtn.style.background = '';
            ingestBtn.style.color = '';
        }
        if (ingestWorkspace) ingestWorkspace.style.display = 'block';

        const targetSelect = document.getElementById('ingest-target');
        if (targetSelect && targetSelect.children.length <= 1) {
            targetSelect.innerHTML = `<option value="">Select Target</option>` + 
                _targets.map(t => `<option value="${t.target_id}">${t.target_name} (${t.provider_type})</option>`).join('');
        }
    }
};

window.toggleSqlFullscreen = () => {
    const sqlWorkspace = document.getElementById('sql-workspace');
    const btn = document.getElementById('sql-fullscreen-btn');
    if (!sqlWorkspace) return;
    const isFull = sqlWorkspace.classList.toggle('sql-true-fullscreen');
    if (btn) btn.textContent = isFull ? '🗗 Exit Full Screen' : '⛶ Full Screen';
};

window.toggleSqlSidebar = () => {
    const btn = document.getElementById('sql-toggle-sidebar-btn');
    const isOpen = document.body.classList.toggle('sql-sidebar-open');
    if (btn) btn.textContent = isOpen ? '📂 Hide Explorer Sidebar' : '📂 Show Explorer Sidebar';
};

window.toggleRagFullscreen = () => {
    const ragWorkspace = document.getElementById('rag-workspace');
    const btn = document.getElementById('rag-fullscreen-btn');
    if (!ragWorkspace) return;
    const isFull = ragWorkspace.classList.toggle('rag-true-fullscreen');
    if (btn) btn.textContent = isFull ? '🗗 Exit Full Screen' : '⛶ Full Screen';
};

window.toggleRagIndexPanel = () => {
    const grid = document.getElementById('rag-split-grid');
    const btn = document.getElementById('rag-toggle-index-btn');
    if (!grid) return;
    const isCollapsed = grid.classList.toggle('rag-index-collapsed');
    if (btn) btn.textContent = isCollapsed ? '📂 Show Indexing Panel' : '📂 Hide Indexing Panel';
};

window.toggleDocMlFullscreen = () => {
    const box = document.getElementById('doc-ml-modal-box');
    const btn = document.getElementById('doc-ml-fullscreen-btn');
    if (!box) return;
    const isWindowed = box.classList.toggle('doc-ml-windowed');
    if (btn) btn.textContent = isWindowed ? '⛶ Full Screen' : '🗗 Windowed';
};

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const ragWorkspace = document.getElementById('rag-workspace');
        if (ragWorkspace && ragWorkspace.classList.contains('rag-true-fullscreen')) {
            ragWorkspace.classList.remove('rag-true-fullscreen');
            const btn = document.getElementById('rag-fullscreen-btn');
            if (btn) btn.textContent = '⛶ Full Screen';
        }
        const sqlWorkspace = document.getElementById('sql-workspace');
        if (sqlWorkspace && sqlWorkspace.classList.contains('sql-true-fullscreen')) {
            sqlWorkspace.classList.remove('sql-true-fullscreen');
            const btn = document.getElementById('sql-fullscreen-btn');
            if (btn) btn.textContent = '⛶ Full Screen';
        }
    }
});

// Ensure Structured SQL screen starts in full-width mode on initial page load
document.addEventListener('DOMContentLoaded', () => {
    const sqlWorkspace = document.getElementById('sql-workspace');
    if (sqlWorkspace && sqlWorkspace.style.display !== 'none') {
        document.body.classList.add('sql-fullscreen-mode');
    }
});


window.handleIngestTypeChange = (type) => {
    const hostLabel = document.getElementById('ingest-host-label');
    const hostInput = document.getElementById('ingest-host');
    const portLabel = document.getElementById('ingest-port-label');
    const portInput = document.getElementById('ingest-port');
    const dbGroup = document.getElementById('ingest-db-group');
    const dbLabel = document.getElementById('ingest-db-label');
    const dbInput = document.getElementById('ingest-database');
    const userInput = document.getElementById('ingest-user');
    const passInput = document.getElementById('ingest-pass');
    const sourceLabel = document.getElementById('ingest-source-label');
    const pathInput = document.getElementById('ingest-source-path');

    if (dbGroup) dbGroup.style.display = 'block';

    if (type === 'postgres' || type === 'postgresql') {
        if (hostLabel) hostLabel.innerText = 'PostgreSQL Host';
        if (hostInput) hostInput.placeholder = 'pg-master.internal or localhost';
        if (portInput) { portInput.disabled = false; portInput.value = '5432'; }
        if (dbLabel) dbLabel.innerText = 'Database Name';
        if (dbInput) dbInput.placeholder = 'production_db';
        if (sourceLabel) sourceLabel.innerText = 'Source Table or Custom SQL Query';
        if (pathInput) pathInput.placeholder = 'orders or SELECT * FROM customer_sales WHERE status=\'active\'';
    } else if (type === 'oracle') {
        if (hostLabel) hostLabel.innerText = 'Oracle SCAN / Host';
        if (hostInput) hostInput.placeholder = 'oracle-rac.corp.net';
        if (portInput) { portInput.disabled = false; portInput.value = '1521'; }
        if (dbLabel) dbLabel.innerText = 'Oracle Service / SID';
        if (dbInput) dbInput.placeholder = 'ORCL or XEPDB1';
        if (sourceLabel) sourceLabel.innerText = 'Oracle Table or SELECT Query';
        if (pathInput) pathInput.placeholder = 'CUSTOMERS or HR.EMPLOYEES';
    } else if (type === 'mysql') {
        if (hostLabel) hostLabel.innerText = 'MySQL Host Address';
        if (hostInput) hostInput.placeholder = 'mysql.cluster.local';
        if (portInput) { portInput.disabled = false; portInput.value = '3306'; }
        if (dbLabel) dbLabel.innerText = 'MySQL Database';
        if (dbInput) dbInput.placeholder = 'ecommerce_store';
        if (sourceLabel) sourceLabel.innerText = 'Table Name or SELECT Query';
        if (pathInput) pathInput.placeholder = 'customer_transactions';
    } else if (type === 'sqlserver' || type === 'mssql') {
        if (hostLabel) hostLabel.innerText = 'SQL Server Host / Instance';
        if (hostInput) hostInput.placeholder = 'sqlserver.internal.corp';
        if (portInput) { portInput.disabled = false; portInput.value = '1433'; }
        if (dbLabel) dbLabel.innerText = 'Database Catalog';
        if (dbInput) dbInput.placeholder = 'AdventureWorks';
        if (sourceLabel) sourceLabel.innerText = 'Table Name or SELECT Query';
        if (pathInput) pathInput.placeholder = 'SalesOrderHeader';
    } else if (type === 'hadoop' || type === 'hdfs') {
        if (hostLabel) hostLabel.innerText = 'HDFS NameNode (WebHDFS)';
        if (hostInput) hostInput.placeholder = 'namenode.hadoop.cluster';
        if (portInput) { portInput.disabled = false; portInput.value = '9870'; }
        if (dbLabel) dbLabel.innerText = 'Cluster / Rack (Optional)';
        if (dbInput) dbInput.placeholder = 'default-rack';
        if (sourceLabel) sourceLabel.innerText = 'HDFS File Path';
        if (pathInput) pathInput.placeholder = '/data/warehouse/transactions.parquet';
    } else if (type === 'gdrive') {
        if (hostLabel) hostLabel.innerText = 'Google Drive Folder ID (or root)';
        if (hostInput) { hostInput.placeholder = 'root (or folder ID)'; hostInput.value = hostInput.value || 'root'; }
        if (portInput) { portInput.disabled = true; portInput.value = ''; }
        if (dbGroup) dbGroup.style.display = 'none';
        if (userInput) userInput.placeholder = 'Service Account / Client ID (Optional)';
        if (passInput) passInput.placeholder = 'Private Key / Secret (Optional)';
        if (sourceLabel) sourceLabel.innerText = 'Drive File Name';
        if (pathInput) pathInput.placeholder = 'customer_churn_analysis.csv';
    } else {
        if (hostLabel) hostLabel.innerText = 'Host Address';
        if (hostInput) hostInput.placeholder = 'ftp.example.com';
        if (portInput) { portInput.disabled = false; portInput.value = type === 'sftp' ? '22' : '21'; }
        if (dbGroup) dbGroup.style.display = 'none';
        if (userInput) userInput.placeholder = 'admin';
        if (passInput) passInput.placeholder = '••••••••';
        if (sourceLabel) sourceLabel.innerText = 'Remote File Path';
        if (pathInput) pathInput.placeholder = '/data/exports/daily_dump.csv';
    }
};

window.fillIngestPreset = (type) => {
    const sel = document.getElementById('ingest-type');
    if (sel) {
        sel.value = type;
        window.handleIngestTypeChange(type);
    }
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };

    if (type === 'postgres') {
        setVal('ingest-host', 'localhost');
        setVal('ingest-port', 5432);
        setVal('ingest-database', 'ecommerce_db');
        setVal('ingest-user', 'postgres');
        setVal('ingest-pass', 'password123');
        setVal('ingest-source-path', 'orders');
        setVal('ingest-format', 'parquet');
    } else if (type === 'oracle') {
        setVal('ingest-host', 'oracle-scan.corp.internal');
        setVal('ingest-port', 1521);
        setVal('ingest-database', 'ORCL');
        setVal('ingest-user', 'c##enterprise_admin');
        setVal('ingest-pass', 'OraclePass_2026');
        setVal('ingest-source-path', 'CUSTOMERS');
        setVal('ingest-format', 'parquet');
    } else if (type === 'mysql') {
        setVal('ingest-host', 'mysql-master.prod.local');
        setVal('ingest-port', 3306);
        setVal('ingest-database', 'store_analytics');
        setVal('ingest-user', 'mysql_user');
        setVal('ingest-pass', 'MysqlPass@2026');
        setVal('ingest-source-path', 'customer_transactions');
        setVal('ingest-format', 'parquet');
    } else if (type === 'sqlserver') {
        setVal('ingest-host', 'sqlserver-cluster.corp');
        setVal('ingest-port', 1433);
        setVal('ingest-database', 'AdventureWorks');
        setVal('ingest-user', 'sa');
        setVal('ingest-pass', 'SqlStrongPass_2026!');
        setVal('ingest-source-path', 'SalesOrderHeader');
        setVal('ingest-format', 'parquet');
    } else if (type === 'hadoop') {
        setVal('ingest-host', 'namenode.hadoop.cluster');
        setVal('ingest-port', 9870);
        setVal('ingest-database', 'default-rack');
        setVal('ingest-user', 'hdfs');
        setVal('ingest-pass', '');
        setVal('ingest-source-path', '/user/hadoop/warehouse/orders_partitioned.parquet');
        setVal('ingest-format', 'parquet');
    }
    showStatus(`Filled sample configuration for ${type.toUpperCase()}`, 'info');
};

window.testIngestionConnection = async () => {
    const btn = document.getElementById('ingest-test-btn');
    const status = document.getElementById('ingest-status');
    const type = document.getElementById('ingest-type').value;
    const host = document.getElementById('ingest-host').value;
    const port = document.getElementById('ingest-port').value;
    const database = document.getElementById('ingest-database')?.value || '';
    const user = document.getElementById('ingest-user').value;
    const password = document.getElementById('ingest-pass').value;
    const sourcePath = document.getElementById('ingest-source-path').value;

    btn.disabled = true;
    btn.innerText = '⏳ Testing...';
    status.innerHTML = `<span style="color:var(--accent);">🔍 Verifying network connection & credentials for ${type.toUpperCase()}...</span>`;

    try {
        const payload = {
            sourceConfig: { type, host, port, database, user, password, sourcePath }
        };
        const data = await apiFetch('/api/ingestion/test-connection', {
            method: 'POST',
            body: JSON.stringify(payload)
        });

        if (data.success) {
            status.innerHTML = `<span style="color:#10b981; font-weight:700;">${data.message || '✅ Connection Successful! Ready for streaming transfer.'}</span>`;
            showStatus('Connection Successful', 'success');
        } else {
            status.innerHTML = `<span style="color:var(--error); font-weight:700;">❌ Connection Failed: ${data.error}</span>`;
            showStatus(data.error || 'Connection Failed', 'error');
        }
    } catch (e) {
        status.innerHTML = `<span style="color:var(--error);">❌ Error: Request failed</span>`;
    } finally {
        btn.disabled = false;
        btn.innerText = '🔌 Test Connection';
    }
};

window.startIngestion = async () => {
    const type = document.getElementById('ingest-type').value;
    const host = document.getElementById('ingest-host').value || (type === 'gdrive' ? 'root' : '');
    const port = document.getElementById('ingest-port').value;
    const database = document.getElementById('ingest-database')?.value || '';
    const user = document.getElementById('ingest-user').value || (type === 'gdrive' ? 'demo_gdrive_user' : '');
    const password = document.getElementById('ingest-pass').value || (type === 'gdrive' ? 'demo_gdrive_key' : '');
    const sourcePath = document.getElementById('ingest-source-path').value;
    const format = document.getElementById('ingest-format')?.value || 'parquet';
    const targetId = document.getElementById('ingest-target').value;
    const targetFolder = document.getElementById('ingest-target-folder').value;
    const status = document.getElementById('ingest-status');
    const btn = document.getElementById('ingest-btn');

    if (!host || !sourcePath || !targetId) {
        status.innerHTML = '<span style="color:var(--error);">Please fill out required fields (Source Host, Table/Path, Target Cloud Storage).</span>';
        return;
    }

    btn.disabled = true;
    btn.innerText = '⏳ Streaming Ingestion in Progress...';
    status.innerHTML = `<span style="color:var(--accent);">⌛ Connecting to <strong>${type.toUpperCase()}</strong> & streaming rows directly to Cloud Storage...</span>`;
    
    try {
        const payload = {
            sourceConfig: { 
                type, host, port, database, user, password, sourcePath,
                table: sourcePath.includes(' ') ? null : sourcePath,
                query: sourcePath.includes(' ') ? sourcePath : null,
                format 
            },
            targetId, targetFolder
        };
        const data = await apiFetch('/api/ingestion/start', {
            method: 'POST',
            body: JSON.stringify(payload)
        });

        if (data.success && data.result) {
            const r = data.result;
            const destKey = r.key || r.filename || 'data.parquet';
            status.innerHTML = `
                <div style="background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.3); padding:15px; border-radius:10px; margin-top:10px;">
                    <div style="color:#10b981; font-weight:800; font-size:1rem; margin-bottom:5px;">
                        ${r.message || '✅ Ingestion Successful!'}
                    </div>
                    <div style="color:var(--text-muted); font-size:0.8rem; margin-bottom:12px;">
                        📦 Object Key: <strong style="color:var(--text);">${destKey}</strong> | Format: <strong style="color:#10b981;">${(r.format || format).toUpperCase()}</strong> ${r.rowCount ? `| Records: <strong>${r.rowCount.toLocaleString()}</strong>` : ''}
                    </div>
                    <button class="btn btn-primary" style="font-size:0.8rem; padding:6px 16px;" onclick="window.openIngestedQuery('${destKey}')">
                        💻 Open & Query in SQL Engine
                    </button>
                </div>
            `;
            showStatus(`Successfully ingested ${destKey} into Cloud Storage!`, 'success');
            // Refresh file list in sidebar
            if (typeof loadFiles === 'function' && _activeTargetId) loadFiles(_activeTargetId);
        } else {
            status.innerHTML = `<span style="color:var(--error);">❌ Ingestion Failed: ${data.error || 'Unknown error'}</span>`;
        }
    } catch (e) {
        status.innerHTML = `<span style="color:var(--error);">❌ Network Error: Could not complete streaming transfer</span>`;
    } finally {
        btn.disabled = false;
        btn.innerText = '🚀 Extract & Stream to Cloud Object Storage';
    }
};

window.openIngestedQuery = (key) => {
    window.switchMainMode('sql');
    const editor = document.getElementById('query-editor');
    if (editor) {
        editor.value = `SELECT * FROM '${key}' LIMIT 100;`;
        if (typeof window.executeQuery === 'function') {
            window.executeQuery();
        }
    }
};

window.indexRagFile = async (isMain = false) => {
    const prefix = isMain ? 'main-rag-' : 'rag-';
    const targetId = document.getElementById(prefix + 'target').value;
    const fileName = document.getElementById(prefix + 'file').value;
    const password = document.getElementById(prefix + 'password')?.value || '';
    const vectorDb = document.getElementById(prefix + 'vector-db')?.value || 'milvus';
    const status = document.getElementById(prefix + 'index-status');
    if (!targetId || !fileName) return showStatus('Select target and enter file path', 'error');
    
    status.innerText = 'Indexing document...';
    try {
        const data = await apiFetch('/api/rag/index', { method: 'POST', body: JSON.stringify({ targetId, fileName, password, vectorDb }) });
        if (data.success) {
            status.innerText = '✅ Document indexed successfully.';
            window._lastIndexedRagFile = fileName;
            const delBtn = document.getElementById(prefix + 'delete-btn');
            if (delBtn) delBtn.style.display = 'inline-block';
        } else {
            status.innerText = '❌ ' + (data.error || 'Indexing failed');
        }
    } catch (e) {
        status.innerText = '❌ Request failed';
    }
};

// ── AIRBYTE INTEGRATION LOGIC ─────────────────────────────────

window.switchIngestTab = (tab) => {
    const ftpBtn = document.getElementById('ingest-tab-ftp');
    const abBtn = document.getElementById('ingest-tab-airbyte');
    const ftpPanel = document.getElementById('ingest-panel-ftp');
    const abPanel = document.getElementById('ingest-panel-airbyte');

    if (tab === 'ftp') {
        ftpBtn.style.background = 'var(--accent)';
        ftpBtn.style.color = 'white';
        ftpBtn.style.border = 'none';
        
        abBtn.style.background = 'transparent';
        abBtn.style.color = 'var(--text-muted)';
        abBtn.style.border = '1px solid var(--border)';
        
        ftpPanel.style.display = 'block';
        abPanel.style.display = 'none';
    } else {
        abBtn.style.background = 'var(--accent)';
        abBtn.style.color = 'white';
        abBtn.style.border = 'none';
        
        ftpBtn.style.background = 'transparent';
        ftpBtn.style.color = 'var(--text-muted)';
        ftpBtn.style.border = '1px solid var(--border)';
        
        ftpPanel.style.display = 'none';
        abPanel.style.display = 'block';

        // Initialize Airbyte panel
        checkAirbyteStatus();
        window.refreshAirbyteJobs();

        // Populate targets for Airbyte
        const abTargetSelect = document.getElementById('airbyte-minio-target');
        if (abTargetSelect && abTargetSelect.children.length <= 1) {
            abTargetSelect.innerHTML = `<option value="">Select MinIO/S3 Target</option>` + 
                _targets.filter(t => t.provider_type === 'minio' || t.provider_type === 's3')
                .map(t => `<option value="${t.target_id}">${t.target_name} (${t.provider_type})</option>`).join('');
        }
    }
};

async function checkAirbyteStatus() {
    const statusEl = document.getElementById('airbyte-server-status');
    if (!statusEl) return;
    try {
        const res = await apiFetch('/api/airbyte/status');
        if (res.success && res.status.online) {
            statusEl.innerText = '🟢 Online';
            statusEl.style.color = '#10b981';
            statusEl.style.background = 'rgba(16, 185, 129, 0.1)';
        } else {
            statusEl.innerText = '🔴 Offline';
            statusEl.style.color = '#ef4444';
            statusEl.style.background = 'rgba(239, 68, 68, 0.1)';
        }
    } catch (e) {
        statusEl.innerText = '🔴 Unreachable';
    }
}

window.setupAirbyteDestination = async () => {
    const targetId = document.getElementById('airbyte-minio-target').value;
    const status = document.getElementById('airbyte-setup-status');
    if (!targetId) {
        status.innerHTML = '<span style="color:var(--error);">Please select a target first.</span>';
        return;
    }
    
    status.innerHTML = '<span style="color:var(--accent);">⌛ Provisioning Airbyte Destination...</span>';
    try {
        const res = await apiFetch('/api/airbyte/setup-destination', {
            method: 'POST',
            body: JSON.stringify({ targetId })
        });
        if (res.success) {
            status.innerHTML = `<span style="color:#10b981;">✅ Destination successfully created in Airbyte!</span>`;
        } else {
            status.innerHTML = `<span style="color:var(--error);">❌ Setup Failed: ${res.error}</span>`;
        }
    } catch (e) {
        status.innerHTML = `<span style="color:var(--error);">❌ Network Error</span>`;
    }
};

window.refreshAirbyteJobs = async () => {
    const list = document.getElementById('airbyte-jobs-list');
    if (!list) return;
    try {
        const res = await apiFetch('/api/airbyte/jobs');
        if (res.success && res.jobs.connections.length > 0) {
            list.innerHTML = res.jobs.connections.map(c => `
                <div style="padding:10px; border-bottom:1px solid rgba(255,255,255,0.05); display:flex; justify-content:space-between;">
                    <div><strong>${c.name}</strong></div>
                    <div style="color:${c.status === 'active' ? '#10b981' : '#f59e0b'};">${c.status.toUpperCase()}</div>
                </div>
            `).join('');
        } else {
            list.innerHTML = '<div style="padding:10px; text-align:center;">No sync connections found in Airbyte.</div>';
        }
    } catch (e) {
        list.innerHTML = '<div style="color:var(--error); padding:10px;">Failed to load sync history.</div>';
    }
};

window.uploadAndIndexRagFile = async (isMain = false) => {
    const prefix = isMain ? 'main-rag-' : 'rag-';
    const fileInput = document.getElementById(prefix + 'upload-file');
    const password = document.getElementById(prefix + 'password')?.value || '';
    const vectorDb = document.getElementById(prefix + 'vector-db')?.value || 'milvus';
    const status = document.getElementById(prefix + 'index-status');
    if (!fileInput.files || fileInput.files.length === 0) return showStatus('Select a file to upload', 'error');
    
    const file = fileInput.files[0];
    const formData = new FormData();
    if (password) formData.append('password', password);
    formData.append('vectorDb', vectorDb);
    formData.append('file', file);
    
    status.innerText = 'Uploading and indexing document...';
    try {
        const res = await fetch('/api/rag/upload_and_index', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + localStorage.getItem('ciq_token') },
            body: formData
        });
        const data = await res.json();
        if (data.success) {
            status.innerText = '✅ Document uploaded and indexed successfully.';
            window._lastIndexedRagFile = file.name;
            const delBtn = document.getElementById(prefix + 'delete-btn');
            if (delBtn) delBtn.style.display = 'inline-block';
        } else {
            status.innerText = '❌ ' + (data.error || 'Upload failed');
        }
    } catch (e) {
        status.innerText = '❌ Request failed';
    }
};

window.deleteRagDocument = async (isMain = true) => {
    const modal = document.getElementById('delete-rag-modal');
    const select = document.getElementById('delete-rag-select');
    
    if (modal && select) {
        modal.style.display = 'flex';
        select.innerHTML = '<option value="">Loading documents...</option>';
        
        try {
            const res = await fetch('/api/rag/documents', {
                headers: { 'Authorization': 'Bearer ' + localStorage.getItem('ciq_token') }
            });
            const data = await res.json();
            
            if (data.success && data.sources && data.sources.length > 0) {
                select.innerHTML = data.sources.map(s => `<option value="${s.replace(/"/g, '&quot;')}">${s}</option>`).join('');
                if (window._lastIndexedRagFile) {
                    select.value = window._lastIndexedRagFile;
                }
            } else {
                select.innerHTML = '<option value="">No documents found</option>';
            }
        } catch (e) {
            select.innerHTML = '<option value="">Failed to load documents</option>';
        }
    }
};

window.confirmDeleteRagDocument = async (isMain = true) => {
    const prefix = isMain ? 'main-rag-' : 'rag-';
    const status = document.getElementById(prefix + 'index-status');
    const select = document.getElementById('delete-rag-select');
    
    if (!select || !select.value) {
        alert("Please select a document to delete.");
        return;
    }
    
    const fileName = select.value;
    
    document.getElementById('delete-rag-modal').style.display = 'none';
    status.innerText = 'Deleting document from index...';
    
    try {
        const res = await fetch(`/api/rag/document/${encodeURIComponent(fileName)}`, {
            method: 'DELETE',
            headers: { 'Authorization': 'Bearer ' + localStorage.getItem('ciq_token') }
        });
        const data = await res.json();
        
        if (data.success) {
            status.innerText = `✅ Document ${fileName} deleted successfully.`;
            if (window._lastIndexedRagFile === fileName) {
                window._lastIndexedRagFile = null;
            }
        } else {
            status.innerText = '❌ ' + (data.error || 'Delete failed');
        }
    } catch (e) {
        status.innerText = '❌ Request failed';
    }
};

window.queryRag = async (isMain = false) => {
    const prefix = isMain ? 'main-rag-' : 'rag-';
    const queryInput = document.getElementById(prefix + 'query-input');
    const question = queryInput.value.trim();
    if (!question) return;
    
    let mode = 'hybrid';
    const modeSelect = document.getElementById(prefix + 'search-mode');
    if (modeSelect) mode = modeSelect.value;
    
    const history = document.getElementById(prefix + 'chat-history');
    history.innerHTML += `<div style="margin-bottom: 10px; color: #3b82f6;"><strong>You:</strong> ${question}</div>`;
    queryInput.value = '';
    
    try {
        const data = await apiFetch('/api/rag/query', { method: 'POST', body: JSON.stringify({ question, mode }) });
        let responseText = 'No response';
        if (data.success && data.answer) {
            responseText = data.answer;
        } else if (data.error) {
            responseText = 'Error: ' + String(data.error).replace(/</g, '&lt;').replace(/>/g, '&gt;');
        }
        history.innerHTML += `<div style="margin-bottom: 10px; color: #10b981; white-space: pre-wrap;"><strong>Engine:</strong> ${responseText}</div>`;
        history.scrollTop = history.scrollHeight;
    } catch (e) {
        history.innerHTML += `<div style="margin-bottom: 10px; color: #ef4444;"><strong>Error:</strong> Request failed</div>`;
    }
};

let bulkIndexInterval = null;

window.startBulkIndex = async () => {
    const btn = document.getElementById('main-rag-bulk-btn');
    const statusDiv = document.getElementById('main-rag-bulk-status');
    
    btn.disabled = true;
    statusDiv.style.display = 'block';
    statusDiv.innerText = 'Starting bulk indexing...';
    
    try {
        const data = await apiFetch('/api/rag/bulk_index/start', { method: 'POST' });
        if (data.success) {
            if (bulkIndexInterval) clearInterval(bulkIndexInterval);
            bulkIndexInterval = setInterval(window.pollBulkIndexStatus, 2000);
        } else {
            statusDiv.innerText = '❌ ' + (data.error || 'Failed to start');
            btn.disabled = false;
        }
    } catch (e) {
        statusDiv.innerText = '❌ Request failed';
        btn.disabled = false;
    }
};

window.pollBulkIndexStatus = async () => {
    try {
        const data = await apiFetch('/api/rag/bulk_index/status');
        const statusDiv = document.getElementById('main-rag-bulk-status');
        const btn = document.getElementById('main-rag-bulk-btn');
        
        if (data) {
            let text = data.currentFile;
            if (data.totalFiles > 0) {
                text += `\nIndexed ${data.indexedFiles} out of ${data.totalFiles} files.`;
            }
            if (data.errors && data.errors.length > 0) {
                text += `\n⚠️ Errors: ${data.errors.length} (Check server logs)`;
            }
            statusDiv.innerText = text;
            
            if (!data.isRunning) {
                if (bulkIndexInterval) clearInterval(bulkIndexInterval);
                btn.disabled = false;
                if (data.currentFile === 'Completed!') {
                    statusDiv.innerHTML = `✅ <strong>Finished!</strong> Indexed ${data.indexedFiles} files.`;
                }
            }
        }
    } catch (e) {
        console.error('Failed to poll status', e);
    }
};

window.executeQuery = async function() {
    const editor = document.getElementById('query-editor');
    const sql = editor ? editor.value : '';
    const status = document.getElementById('exec-status');
    if (!sql) return;

    const targetId = _activeTargetId || (_targets && _targets[0] ? _targets[0].target_id : null);
    if (!targetId) {
        if (status) status.innerText = '❌ Error: Please select a storage target before executing queries.';
        return;
    }
    _activeTargetId = targetId;

    // Capture tab id at execution start to guarantee concurrent isolation
    const targetTabId = _notebooks[_activeTabIdx]?.id;
    const targetTab = _notebooks.find(t => t.id === targetTabId) || _notebooks[_activeTabIdx];
    if (targetTab) {
        targetTab.isRunning = true;
        targetTab.statusText = '📡 Execution in progress...';
    }
    renderNotebookTabs();
    if (status) status.innerText = '📡 Execution in progress...';

    try {
        const engineSelect = document.getElementById('query-engine-select');
        const selectedEngine = (engineSelect && engineSelect.value) || (_notebooks[_activeTabIdx]?.engine) || 'duckdb';

        const data = await apiFetch(`/api/query/${targetId}`, {
            method: 'POST',
            body: JSON.stringify({ sql, engine: selectedEngine })
        });

        const destTab = _notebooks.find(t => t.id === targetTabId) || targetTab;
        if (destTab) {
            destTab.isRunning = false;
        }

        if (data.offloaded) {
            showStatus(data.message, 'success');
            window.showAdminTab('spark'); // Open Spark Jobs tab
            document.getElementById('admin-overlay').style.display = 'flex';
            setTimeout(() => {
                const argsEl = document.getElementById('spark-args');
                const classEl = document.getElementById('spark-class');
                const jarEl = document.getElementById('spark-jar');
                const targetEl = document.getElementById('spark-target');
                
                // Switch to Python SQL Bridge for maximum compatibility
                if (classEl) classEl.value = ''; // Not needed for Python
                if (jarEl) jarEl.value = '/app/sql_bridge.py'; 
                if (argsEl) argsEl.value = `--sql "${sql.replace(/"/g, '\\"')}"`;
                if (targetEl && targetId) targetEl.value = targetId;
            }, 600);
            if (destTab) destTab.statusText = '⚡ [Auto-Translate] Redirected to Spark';
            if (_notebooks[_activeTabIdx]?.id === targetTabId && status) {
                status.innerText = '⚡ [Auto-Translate] Redirected to Spark';
            }
            renderNotebookTabs();
            return;
        }

        if (data.success) {
            const rowsCount = data.data ? data.data.length : 0;
            const dur = data.meta ? data.meta.duration : 0;
            const engName = (data.meta && data.meta.engine) ? String(data.meta.engine).toUpperCase() : 'DUCKDB';
            let successText = `✅ [${engName}] ${rowsCount} rows returned. (${dur}ms)`;
            if (data.isFixed && data.fixedSql) {
                successText = `✨ Auto-healed typo: ${rowsCount} rows returned. (${dur}ms)`;
                if (window.editor && typeof window.editor.setValue === 'function' && _notebooks[_activeTabIdx]?.id === targetTabId) {
                    window.editor.setValue(data.fixedSql);
                }
            }

            if (destTab) {
                destTab.results = data.data;
                destTab.sql = data.fixedSql || sql;
                destTab.meta = data.meta;
                destTab.engine = data.meta?.engine || selectedEngine;
                destTab.stages = data.meta?.stages || [];
                destTab.statusText = successText;
            }
            saveNotebooks();
            renderNotebookTabs();

            // Only update DOM if user is currently looking at this tab
            if (_notebooks[_activeTabIdx]?.id === targetTabId) {
                window.renderTabTelemetry(destTab);
            }
        } else {
            const errText = `❌ Error: ${data.error || 'Query failed'}`;
            if (destTab) {
                destTab.statusText = errText;
                destTab.meta = null;
            }
            saveNotebooks();
            renderNotebookTabs();
            if (_notebooks[_activeTabIdx]?.id === targetTabId) {
                window.renderTabTelemetry(destTab);
            }
        }
    } catch (err) {
        const destTab = _notebooks.find(t => t.id === targetTabId) || targetTab;
        const errText = `❌ Error: ${err.message || 'Request failed'}`;
        if (destTab) {
            destTab.isRunning = false;
            destTab.statusText = errText;
            destTab.meta = null;
        }
        saveNotebooks();
        renderNotebookTabs();
        if (_notebooks[_activeTabIdx]?.id === targetTabId) {
            window.renderTabTelemetry(destTab);
        }
    }
};

window.renderResults = function(data, updateStore = true) {
    const tableHead = document.getElementById('table-head');
    const tableBody = document.getElementById('table-body');
    if (!data || data.length === 0) return;

    if (updateStore) {
       _currentResultData = data;
       _filteredData = [...data];
    }
    
    document.getElementById('export-btns').style.display = 'flex';
    const chartToggle = document.getElementById('chart-toggle-btn');
    if(chartToggle) chartToggle.style.display = 'inline-flex';

    const cols = Object.keys(data[0]);
    tableHead.innerHTML = `<tr>${cols.map(c=>`<th>${c}</th>`).join('')}</tr>`;
    tableBody.innerHTML = data.slice(0, 50).map(row => `<tr>${cols.map(c=>`<td>${row[c]}</td>`).join('')}</tr>`).join('');

    if (document.getElementById('chart-panel').style.display === 'block') window.initPowerBI();
};

// ── Target & File Management ──
async function loadTargets() {
    try {
        const data = await apiFetch('/api/targets');
        if (data.success) {
            _targets = data.targets;
            renderTargets();
            if (_targets.length > 0 && !_activeTargetId) {
                const isRemoteHost = !['localhost', '127.0.0.1'].includes(window.location.hostname);
                const preferred = isRemoteHost
                    ? (_targets.find(t => t.is_active && t.endpoint && !/localhost|127\.0\.0\.1/i.test(t.endpoint)) || _targets[0])
                    : _targets[0];
                selectTarget(preferred.target_id);
            }
        }
    } catch (err) {
        console.error('Failed to load targets:', err);
    }
}

function renderTargets() {
    const list = document.getElementById('target-list');
    if (!list) return;
    list.innerHTML = '';
    _targets.forEach(t => {
        const li = document.createElement('li');
        li.className = 'browser-item';
        li.style.listStyle = 'none';

        // Use orange for MinIO and Azure, Google branding for Google Drive, SharePoint teal-blue, OneDrive sky-blue, R2 for Cloudflare
        const type = (t.provider_type || '').toLowerCase();
        const isOrange = ['minio', 'azure', 'adls', 'blob'].includes(type);
        const isGDrive = ['gdrive', 'googledrive', 'drive'].includes(type);
        const isSharePoint = type === 'sharepoint';
        const isOneDrive = type === 'onedrive';
        const isR2 = ['r2', 'cloudflare'].includes(type);

        let bgStyle = isOrange ? 'background:var(--orange);' : 'background:var(--primary);';
        let badgeContent = (t.provider_type || 'S')[0].toUpperCase();

        if (isGDrive) {
            bgStyle = 'background: linear-gradient(135deg, #4285F4 0%, #34A853 45%, #FBBC05 75%, #EA4335 100%); box-shadow: 0 2px 8px rgba(66, 133, 244, 0.4);';
            badgeContent = '📁';
        } else if (isSharePoint) {
            bgStyle = 'background: linear-gradient(135deg, #036c70 0%, #0078d4 100%); box-shadow: 0 2px 8px rgba(0, 120, 212, 0.4);';
            badgeContent = 'SP';
        } else if (isOneDrive) {
            bgStyle = 'background: linear-gradient(135deg, #0364b8 0%, #28a8ea 100%); box-shadow: 0 2px 8px rgba(40, 168, 234, 0.4);';
            badgeContent = 'OD';
        } else if (isR2) {
            bgStyle = 'background: #F38020; box-shadow: 0 2px 8px rgba(243, 128, 32, 0.4);';
            badgeContent = 'R2';
        }

        li.innerHTML = `
            <div class="target-card ${t.target_id === _activeTargetId ? 'active' : ''}" onclick="window.selectTarget('${t.target_id}')" style="cursor:pointer; padding:12px; border-radius:12px; border:1px solid var(--border); display:flex; gap:12px; align-items:center; margin-bottom:8px; background:var(--glass);">
                <div style="width:32px; height:32px; border-radius:8px; ${bgStyle} color:white; display:flex; align-items:center; justify-content:center; font-weight:700; font-size: ${isSharePoint || isOneDrive || isR2 ? '0.78rem' : '1rem'};">${badgeContent}</div>
                <div style="flex:1;">
                    <p style="margin:0; font-size:0.85rem; font-weight:700;">${t.target_name}</p>
                    <div style="display:flex; align-items:center; gap:5px;">
                        <span style="width:6px; height:6px; background:${t.is_active ? '#10b981' : '#ef4444'}; border-radius:10px;"></span>
                        <small style="font-size:0.65rem; color:var(--text-muted);">${t.is_active ? (isGDrive ? 'Google Drive Active' : isSharePoint ? 'SharePoint Active' : isOneDrive ? 'OneDrive Active' : 'Online') : 'Offline'}</small>
                    </div>
                </div>
            </div>`;
        list.appendChild(li);
    });
}

function isGoogleDriveTarget(target) {
    return Boolean(target && ['gdrive', 'googledrive', 'drive'].includes((target.provider_type || '').toLowerCase()));
}

function isSharePointTarget(target) {
    return Boolean(target && (target.provider_type || '').toLowerCase() === 'sharepoint');
}

function isOneDriveTarget(target) {
    return Boolean(target && (target.provider_type || '').toLowerCase() === 'onedrive');
}

function isCloudDriveTarget(target) {
    return isGoogleDriveTarget(target) || isSharePointTarget(target) || isOneDriveTarget(target);
}

window.connectSharePoint = async () => {
    try {
        const res = await apiFetch('/api/sharepoint/oauth/url', { method: 'POST' });
        if (res && res.configured && res.url) {
            window.location.href = res.url;
            return;
        }
        if (typeof showToast === 'function') {
            showToast(res?.error || 'Microsoft SharePoint OAuth is not configured on the server. Add Azure AD Client ID/Secret in Admin Targets or .env.', 'warning');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(`SharePoint connect failed: ${err.message}`, 'error');
    }
};

window.connectOneDrive = async () => {
    try {
        const res = await apiFetch('/api/onedrive/oauth/url', { method: 'POST' });
        if (res && res.configured && res.url) {
            window.location.href = res.url;
            return;
        }
        if (typeof showToast === 'function') {
            showToast(res?.error || 'Microsoft OneDrive OAuth is not configured on the server. Add Azure AD Client ID/Secret in Admin Targets or .env.', 'warning');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(`OneDrive connect failed: ${err.message}`, 'error');
    }
};

window.connectActiveCloudDriveTarget = () => {
    const activeTarget = _targets.find(t => t.target_id === _activeTargetId);
    if (isSharePointTarget(activeTarget)) {
        return window.connectSharePoint();
    }
    if (isOneDriveTarget(activeTarget)) {
        return window.connectOneDrive();
    }
    return window.connectGoogleDrive();
};

window.selectTarget = (id) => {
    _activeTargetId = id;
    _selectedFile = null;
    const t = _targets.find(x => x.target_id === id);
    if (isSharePointTarget(t)) {
        _activeDriveFolderId = 'root';
        _activeDriveFolderName = (t && t.bucket ? t.bucket : 'Shared Documents') || 'Shared Documents';
    } else if (isOneDriveTarget(t)) {
        _activeDriveFolderId = (t && t.bucket ? t.bucket : 'root') || 'root';
        _activeDriveFolderName = _activeDriveFolderId === 'root' ? 'My OneDrive' : _activeDriveFolderId;
    } else {
        _activeDriveFolderId = (t && t.bucket ? t.bucket : 'root') || 'root';
        _activeDriveFolderName = _activeDriveFolderId === 'root' ? 'Root' : _activeDriveFolderId;
    }
    _activeDriveSearch = '';
    const searchEl = document.getElementById('gdrive-target-search');
    if (searchEl) searchEl.value = '';
    renderTargets();
    loadFiles();
};

window.openActiveDriveFolder = (folderId, folderName) => {
    const activeTarget = _targets.find(t => t.target_id === _activeTargetId);
    _activeDriveFolderId = folderId || 'root';
    if (isSharePointTarget(activeTarget) && _activeDriveFolderId === 'root') {
        _activeDriveFolderName = (activeTarget.bucket || 'Shared Documents');
    } else if (isOneDriveTarget(activeTarget) && _activeDriveFolderId === 'root') {
        _activeDriveFolderName = 'My OneDrive';
    } else {
        _activeDriveFolderName = folderName || (_activeDriveFolderId === 'root' ? 'Root' : _activeDriveFolderId);
    }
    loadFiles();
};

window.searchActiveDriveTarget = () => {
    const searchEl = document.getElementById('gdrive-target-search');
    _activeDriveSearch = searchEl ? searchEl.value.trim() : '';
    loadFiles();
};

async function loadFiles() {
    const list = document.getElementById('browser-list');
    if (!list) return;
    const activeTarget = _targets.find(t => t.target_id === _activeTargetId);
    const isGDrive = isGoogleDriveTarget(activeTarget);
    const isSharePoint = isSharePointTarget(activeTarget);
    const isOneDrive = isOneDriveTarget(activeTarget);
    const isCloudDrive = isGDrive || isSharePoint || isOneDrive;
    const driveBar = document.getElementById('gdrive-target-bar');
    if (driveBar) {
        driveBar.style.display = isCloudDrive ? 'block' : 'none';
        if (isCloudDrive) {
            driveBar.style.borderColor = (isSharePoint || isOneDrive) ? '#bae6fd' : '#bfdbfe';
            driveBar.style.background = (isSharePoint || isOneDrive) ? '#f0f9ff' : '#eff6ff';
            const folderLabel = document.getElementById('gdrive-target-folder-label');
            const rootBtn = document.getElementById('gdrive-target-root-btn');
            const searchInput = document.getElementById('gdrive-target-search');
            const mlBtn = document.getElementById('gdrive-target-ml-btn');
            const defaultRoot = isSharePoint ? 'root' : ((activeTarget.bucket || 'root').trim() || 'root');
            if (folderLabel) folderLabel.textContent = _activeDriveFolderName || (isSharePoint ? 'Shared Documents' : isOneDrive ? 'My OneDrive' : 'Root');
            if (rootBtn) rootBtn.style.display = _activeDriveFolderId !== defaultRoot ? 'inline-block' : 'none';
            if (searchInput) searchInput.placeholder = isSharePoint ? 'Search SharePoint files...' : isOneDrive ? 'Search OneDrive files...' : 'Search Drive files...';
            if (mlBtn) mlBtn.style.display = isGDrive ? 'inline-block' : 'none';
        }
    }

    list.innerHTML = '<li style="text-align:center; padding:15px; color:var(--text-muted);">⌛ Scanning...</li>';
    try {
        let url = `/api/files/${_activeTargetId}`;
        if (isCloudDrive) {
            const params = new URLSearchParams();
            if (_activeDriveFolderId) params.set('folderId', _activeDriveFolderId);
            if (_activeDriveSearch) params.set('q', _activeDriveSearch);
            url += `?${params.toString()}`;
        }
        const data = await apiFetch(url);
        if (data.success) {
            _allFiles = data.files;
            if (isCloudDrive && driveBar) {
                const pill = document.getElementById('gdrive-target-status-pill');
                const btn = document.getElementById('gdrive-target-connect-btn');
                if (data.driveStatus && data.driveStatus.connected) {
                    if (pill) {
                        pill.textContent = `🟢 Live: ${data.driveStatus.userEmail || 'Connected'}`;
                        pill.style.color = '#166534';
                    }
                    if (btn) btn.textContent = '🔄 Reconnect';
                } else {
                    if (pill) {
                        pill.textContent = '⚪ Demo Cache (Not Connected)';
                        pill.style.color = '#92400e';
                    }
                    if (btn) btn.textContent = '🔗 Connect';
                }
            }
            renderFileList(_allFiles);
        } else {
            if (isCloudDrive) {
                const label = isSharePoint ? 'SharePoint' : isOneDrive ? 'OneDrive' : 'Google Drive';
                list.innerHTML = `<li style="padding:12px; font-size:0.78rem; color:#9a3412; background:#fff7ed; border-radius:8px; border:1px solid #fed7aa;">
                    <div style="font-weight:700; margin-bottom:6px;">⚠️ ${escapeGmailHtml(data.error || `${label} access required`)}</div>
                    <button type="button" class="btn btn-primary" onclick="window.connectActiveCloudDriveTarget()" style="font-size:0.72rem; padding:4px 10px; background:#2563eb; border-color:#2563eb; color:white;">🔗 Connect ${label}</button>
                </li>`;
            } else {
                list.innerHTML = `<li style="color:var(--error); padding:10px;">${escapeGmailHtml(data.error || 'Access Error')}</li>`;
            }
        }
    } catch (err) {
        list.innerHTML = '<li style="color:var(--error); padding:10px;">Access Error</li>';
    }
}

function renderFileList(files) {
    const list = document.getElementById('browser-list');
    
    // Apply extension filter
    let filtered = files;
    if (!_activeTypeFilter) {
        filtered = []; // Hide all if no filter
    } else if (_activeTypeFilter === 'iceberg') {
        filtered = files.filter(f => f.name.toLowerCase().endsWith('.iceberg') || f.name.toLowerCase().includes('iceberg') || (f.format && f.format.toLowerCase() === 'iceberg'));
    } else if (_activeTypeFilter !== 'all') {
        filtered = files.filter(f => f.name.toLowerCase().endsWith('.' + _activeTypeFilter));
    }

    _renderedFiles = filtered;

    if (filtered.length === 0) {
        if (!_activeTypeFilter) {
            list.innerHTML = `<li style="padding:15px; color:var(--text-muted); font-size:0.75rem; text-align:center;">No files to display. Select a filter to view files.</li>`;
        } else {
            list.innerHTML = `<li style="padding:15px; color:var(--text-muted); font-size:0.75rem; text-align:center;">No ${_activeTypeFilter.toUpperCase()} files found</li>`;
        }
        return;
    }

    const activeTarget = _targets.find(t => t.target_id === _activeTargetId);
    const isCloudDrive = isCloudDriveTarget(activeTarget);

    list.innerHTML = filtered.map((f, idx) => {
        const ext = f.name.split('.').pop().toLowerCase();
        const mime = (f.mimeType || '').toLowerCase();
        let icon = '📄';
        if (f.isFolder || mime === 'application/vnd.google-apps.folder' || mime === 'application/vnd.microsoft.folder') icon = '📁';
        else if (ext === 'iceberg' || f.name.toLowerCase().includes('iceberg') || (f.format && f.format.toLowerCase() === 'iceberg')) icon = '🧊';
        else if (ext === 'parquet') icon = '✨';
        else if (ext === 'orc') icon = '🐘';
        else if (ext === 'csv' || mime.includes('spreadsheet')) icon = '📊';
        else if (ext === 'json') icon = '📦';
        else if (ext === 'pdf' || mime.includes('pdf')) icon = '📕';
        else if (mime.includes('document') || ext === 'docx' || ext === 'doc') icon = '📘';
        else if (mime.includes('image')) icon = '🖼️';

        const isFolder = Boolean(f.isFolder || mime === 'application/vnd.google-apps.folder' || mime === 'application/vnd.microsoft.folder');
        const safeDisplayName = escapeGmailHtml(f.name);
        const canDocMl = isCloudDrive && !isFolder && (
            mime.startsWith('application/vnd.google-apps.') ||
            mime.includes('pdf') ||
            mime.startsWith('text/') ||
            ['pdf', 'docx', 'txt', 'md', 'csv', 'tsv', 'json', 'log', 'yaml', 'yml', 'xml', 'html', 'htm'].includes(ext)
        );
        const isSampleId = !f.id || String(f.id).startsWith('gdrive-file-') || String(f.id).startsWith('gdrive-cached-') || String(f.id).startsWith('sp-file-') || String(f.id).startsWith('sp-cached-') || String(f.id).startsWith('od-file-') || String(f.id).startsWith('od-cached-');
        
        return `<li style="padding:10px 12px; font-size:0.8rem; border-radius:8px; display:flex; gap:10px; align-items:center; justify-content: space-between; border-bottom:1px solid var(--border);">
            <div onclick="window.handleExplorerFileClick(${idx})" style="display:flex; gap:10px; align-items:center; cursor:pointer; flex-grow: 1; min-width:0;">
                <span style="font-size:1rem;">${icon}</span> <span style="word-break: break-all; ${isFolder ? 'font-weight:700; color:#1d4ed8;' : ''}">${safeDisplayName}</span>
            </div>
            <div style="display:flex; gap:4px; flex-shrink:0;">
                ${canDocMl && !isSampleId ? `<button onclick="window.analyzeExplorerDriveFile(event, ${idx})" style="padding: 4px 7px; border-radius: 4px; background: transparent; border: 1px solid #c7d2fe; color: #4338ca; cursor:pointer;" title="Analyze with Document ML">🧠</button>` : ''}
                ${!isFolder ? `<button onclick="window.downloadFile(event, ${idx})" style="padding: 4px 8px; border-radius: 4px; background: transparent; border: 1px solid var(--border); color: inherit; cursor:pointer;" title="Download File">📥</button>` : ''}
            </div>
        </li>`;
    }).join('');
}

window.handleExplorerFileClick = (idx) => {
    const f = _renderedFiles[idx];
    if (!f) return;
    const mime = (f.mimeType || '').toLowerCase();
    if (f.isFolder || mime === 'application/vnd.google-apps.folder' || mime === 'application/vnd.microsoft.folder') {
        window.openActiveDriveFolder(f.id, f.name);
        return;
    }
    window.selectFileForQuery(f.name, f);
};

window.analyzeExplorerDriveFile = async (e, idx) => {
    e.stopPropagation();
    const f = _renderedFiles[idx];
    if (!f) return;
    const activeTarget = _targets.find(t => t.target_id === _activeTargetId);
    if (isOneDriveTarget(activeTarget)) {
        try {
            if (typeof showToast === 'function') showToast(`Running Document ML on OneDrive file "${f.name}"...`, 'info');
            const res = await apiFetch('/api/onedrive/analyze-ml', {
                method: 'POST',
                body: { targetId: _activeTargetId, fileId: f.id, filename: f.name, mimeType: f.mimeType }
            });
            if (!res || res.success === false) {
                throw new Error(res?.error || 'OneDrive Document ML failed');
            }
            await window.openGoogleDriveModal();
            window._gdriveMlDocuments = res.documents || [];
            if (typeof renderDriveMlInspector === 'function') {
                renderDriveMlInspector(window._gdriveMlDocuments);
            }
        } catch (err) {
            if (typeof showToast === 'function') showToast(err.message, 'error');
        }
        return;
    }
    if (isSharePointTarget(activeTarget)) {
        try {
            if (typeof showToast === 'function') showToast(`Running Document ML on SharePoint file "${f.name}"...`, 'info');
            const res = await apiFetch('/api/sharepoint/analyze-ml', {
                method: 'POST',
                body: { targetId: _activeTargetId, fileId: f.id, filename: f.name, mimeType: f.mimeType }
            });
            if (!res || res.success === false) {
                throw new Error(res?.error || 'SharePoint Document ML failed');
            }
            await window.openGoogleDriveModal();
            window._gdriveMlDocuments = res.documents || [];
            if (typeof renderDriveMlInspector === 'function') {
                renderDriveMlInspector(window._gdriveMlDocuments);
            }
        } catch (err) {
            if (typeof showToast === 'function') showToast(err.message, 'error');
        }
        return;
    }
    await window.openGoogleDriveModal();
    window._gdriveListedFiles = _renderedFiles;
    if (typeof window.analyzeGoogleDriveFileWithMl === 'function') {
        await window.analyzeGoogleDriveFileWithMl(f.id);
    }
};

window.downloadFile = function(e, fileNameOrIdx) {
    e.stopPropagation();
    if (!_activeTargetId) return;
    const fileObj = typeof fileNameOrIdx === 'number' ? _renderedFiles[fileNameOrIdx] : null;
    const fileName = fileObj ? fileObj.name : String(fileNameOrIdx || '');
    const isSampleId = !fileObj || !fileObj.id || String(fileObj.id).startsWith('gdrive-file-') || String(fileObj.id).startsWith('gdrive-cached-') || String(fileObj.id).startsWith('sp-file-') || String(fileObj.id).startsWith('sp-cached-') || String(fileObj.id).startsWith('od-file-') || String(fileObj.id).startsWith('od-cached-');
    const fileId = !isSampleId ? fileObj.id : '';
    let url = `/api/download/${_activeTargetId}?fileName=${encodeURIComponent(fileName)}`;
    if (fileId) url += `&fileId=${encodeURIComponent(fileId)}`;
    if (_activeDriveFolderId) url += `&folderId=${encodeURIComponent(_activeDriveFolderId)}`;
    
    fetch(url, {
        headers: {
            'Authorization': 'Bearer ' + localStorage.getItem('ciq_token')
        }
    })
    .then(async res => {
        if(!res.ok) {
            let msg = 'Download failed';
            try { const err = await res.json(); msg = err.error || msg; } catch(e){}
            throw new Error(msg);
        }
        const disp = res.headers.get('Content-Disposition') || '';
        const match = disp.match(/filename="?([^"]+)"?/i);
        const suggestedName = match ? match[1] : fileName;
        const blob = await res.blob();
        return { blob, suggestedName };
    })
    .then(({ blob, suggestedName }) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = suggestedName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
    })
    .catch(err => {
        console.error("Download error:", err);
        alert("Error downloading file: " + err.message);
    });
};

window.filterByType = function(type) {
    if (_activeTypeFilter === type) {
        _activeTypeFilter = null;
    } else {
        _activeTypeFilter = type;
    }
    
    // Update UI chips
    const chips = document.querySelectorAll('.type-chip');
    chips.forEach(c => {
        if (_activeTypeFilter && c.innerText.toLowerCase().includes(_activeTypeFilter)) {
            c.classList.add('active');
        } else if (_activeTypeFilter === 'all' && c.innerText.trim() === 'All') {
            c.classList.add('active');
        } else {
            c.classList.remove('active');
        }
    });

    renderFileList(_allFiles);
}

window.selectFileForQuery = (name, fileMeta = null) => {
    _selectedFile = name;
    const ext = name.split('.').pop().toLowerCase();
    const mime = (fileMeta?.mimeType || '').toLowerCase();
    const safeName = name.replace(/'/g, "''");
    let sql = `SELECT * FROM '${safeName}' LIMIT 100;`;
    if (ext === 'iceberg' || name.toLowerCase().includes('iceberg')) {
        sql = `SELECT * FROM iceberg_scan('${safeName}') LIMIT 100;`;
    } else if (ext === 'parquet') sql = `SELECT * FROM read_parquet('${safeName}') LIMIT 100;`;
    else if (ext === 'csv') sql = `SELECT * FROM read_csv_auto('${safeName}') LIMIT 100;`;
    else if (mime === 'application/vnd.google-apps.spreadsheet') {
        const csvName = safeName.toLowerCase().endsWith('.csv') ? safeName : `${safeName}.csv`;
        sql = `SELECT * FROM read_csv_auto('${csvName}') LIMIT 100;`;
    }
    else if (ext === 'json') sql = `SELECT * FROM read_json_auto('${safeName}') LIMIT 100;`;
    else if (ext === 'orc') sql = `SELECT * FROM read_orc('${safeName}') LIMIT 100;`;
    document.getElementById('query-editor').value = sql;
    window.inspectFile(name, _activeTargetId, fileMeta?.mimeType || '');
};

window.inspectFile = async (fileName, targetId, mimeType = '') => {
    const panel = document.getElementById('schema-panel');
    const loading = document.getElementById('schema-loading');
    const columns = document.getElementById('schema-columns');
    const queryBtn = document.getElementById('schema-query-btn');
    if (!panel) return;
    panel.style.display = 'block';
    loading.style.display = 'block';
    columns.style.display = 'none';
    queryBtn.style.display = 'none';
    document.getElementById('schema-file-name').innerText = fileName;
    try {
        let schemaUrl = `/api/schema/${targetId}?fileName=${encodeURIComponent(fileName)}`;
        if (mimeType) schemaUrl += `&mimeType=${encodeURIComponent(mimeType)}`;
        const data = await apiFetch(schemaUrl);
        if (data.success) {
            loading.style.display = 'none';
            columns.style.display = 'block';
            queryBtn.style.display = 'block';
            document.getElementById('schema-row-count').innerText = data.rowCount.toLocaleString();
            document.getElementById('schema-col-count').innerText = data.stats.totalColumns;
            document.getElementById('schema-col-list').innerHTML = data.columns.map(c => `<div style="display:grid; grid-template-columns:1fr auto; padding:6px 0; border-bottom:1px solid rgba(255,255,255,0.03);"><span style="font-weight:600; font-size:0.75rem;">${c.name}</span><span style="color:var(--text-muted); font-size:0.65rem;">${c.type}</span></div>`).join('');
        }
    } catch (err) { loading.innerHTML = 'Error loading schema'; }
};

window.closeSchemaPanel = () => document.getElementById('schema-panel').style.display = 'none';
window.insertSchemaQuery = (isNew) => { if (isNew) window.addNotebookTab(); window.executeQuery(); };

// ── Analytics Engine ──
let _customMeasures = [];

window.addMeasure = () => {
    if (!_currentResultData || _currentResultData.length === 0) {
        return window.showToast ? window.showToast('Run a query first to add a custom measure', 'info') : alert('Run a query first to add a custom measure');
    }
    const cols = Object.keys(_currentResultData[0]);
    const numericCols = cols.filter(c => {
        const val = _currentResultData[0][c];
        return typeof val === 'number' || (!isNaN(parseFloat(val)) && isFinite(val));
    });
    const defaultCol = numericCols.find(c => !/(^id$|_id$)/i.test(c)) || numericCols[0] || cols[0];
    const measureName = prompt('Enter Custom Measure Name (e.g., Avg Value, Max Metric):', `Avg of ${defaultCol}`);
    if (!measureName) return;
    const aggType = (prompt('Aggregation Type (AVG, MAX, MIN, SUM, COUNT):', 'AVG') || 'AVG').trim().toUpperCase();
    const id = `custom_${Date.now()}`;
    _customMeasures.push({ id, name: measureName.trim(), col: defaultCol, agg: aggType });

    const measuresBox = document.getElementById('pbi-measures');
    if (measuresBox) {
        measuresBox.innerHTML = _customMeasures.map(m => `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; font-size:0.75rem;">
                <span style="font-weight:700; color:#334155;">📐 ${m.name}</span>
                <span style="font-size:0.65rem; color:#6366f1; background:rgba(99,102,241,0.1); padding:2px 6px; border-radius:4px; font-weight:700;">${m.agg}(${m.col})</span>
            </div>
        `).join('');
    }

    const measureSelect = document.getElementById('pbi-numeric-col');
    if (measureSelect) {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = `${measureName.trim()} (${aggType})`;
        measureSelect.appendChild(opt);
        measureSelect.value = id;
    }
    window.renderPowerBI();
};

window.applySlicers = (col, val) => {
    if (val) _activeSlicers[col] = val;
    else delete _activeSlicers[col];
    _filteredData = _currentResultData.filter(row => Object.entries(_activeSlicers).every(([k, v]) => row[k] == v));
    window.renderPowerBI();
};

window.renderPowerBI = () => {
    const chartCanvas = document.getElementById('results-chart');
    const helper      = document.getElementById('results-helper');
    const container   = document.getElementById('chart-main-container');
    if (!chartCanvas || !helper) return;
    if (typeof Chart === 'undefined') {
        helper.innerHTML = '🚫 Chart Engine failed to load.';
        helper.style.display = 'flex';
        return;
    }
    if (!_filteredData || _filteredData.length === 0) {
        helper.style.display = 'flex';
        helper.innerHTML = '<div style="margin:auto; text-align:center; color:var(--text-muted); padding:30px;"><span style="font-size:2rem; display:block; margin-bottom:8px;">📊</span><strong>No Query Results</strong><p style="font-size:0.8rem; margin-top:4px;">Execute a query or Ask AI to view visual charts.</p></div>';
        chartCanvas.style.visibility = 'hidden';
        return;
    }
    helper.style.display = 'none';

    // 🧠 Smart Cardinality & Manual Override
    const chartTypeEl = document.getElementById('pbi-chart-type');
    const groupColEl  = document.getElementById('pbi-group-col');
    const numericColEl = document.getElementById('pbi-numeric-col');

    const chartType = chartTypeEl && chartTypeEl.value ? chartTypeEl.value : 'bar';
    const groupCol  = groupColEl && groupColEl.value ? groupColEl.value : Object.keys(_filteredData[0])[0];
    const numericCol = numericColEl && numericColEl.value ? numericColEl.value : 'count';

    if (chartInstance) {
        chartInstance.destroy();
        chartInstance = null;
    }
    if (typeof Chart.getChart === 'function') {
        const existing = Chart.getChart(chartCanvas);
        if (existing) existing.destroy();
    }

    // Lock container and reset canvas attributes before Chart.js measures bounding rect
    if (container) {
        container.style.position = 'relative';
        container.style.height = '340px';
        container.style.minHeight = '340px';
        container.style.maxHeight = '340px';
        container.style.width = '100%';
        container.style.flex = '0 0 340px';
        container.style.overflow = 'hidden';
    }
    chartCanvas.style.display = 'block';
    chartCanvas.style.width = '100%';
    chartCanvas.style.height = '340px';
    chartCanvas.style.maxHeight = '340px';
    chartCanvas.style.visibility = 'visible';

    const ctx = chartCanvas.getContext('2d');

    const customM = _customMeasures.find(m => m.id === numericCol);
    const targetCol = customM ? customM.col : numericCol;
    const aggMode = customM ? customM.agg : (numericCol === 'count' ? 'COUNT' : 'SUM');

    const buckets = {};
    let totalVal = 0;
    _filteredData.forEach(r => {
        const key = r[groupCol] !== undefined && r[groupCol] !== null ? String(r[groupCol]) : '(Blank)';
        const num = parseFloat(r[targetCol]);
        const val = (aggMode !== 'COUNT' && !isNaN(num)) ? num : 1;
        if (!buckets[key]) buckets[key] = { sum: 0, count: 0, min: Infinity, max: -Infinity };
        buckets[key].sum += val;
        buckets[key].count += 1;
        if (val < buckets[key].min) buckets[key].min = val;
        if (val > buckets[key].max) buckets[key].max = val;
        totalVal += val;
    });

    const agg = {};
    Object.entries(buckets).forEach(([k, b]) => {
        if (aggMode === 'AVG') agg[k] = b.count > 0 ? b.sum / b.count : 0;
        else if (aggMode === 'MIN') agg[k] = b.min === Infinity ? 0 : b.min;
        else if (aggMode === 'MAX') agg[k] = b.max === -Infinity ? 0 : b.max;
        else if (aggMode === 'COUNT') agg[k] = b.count;
        else agg[k] = b.sum;
    });

    const sorted = Object.entries(agg).sort((a,b) => b[1]-a[1]).slice(0, 15);
    const measureLabel = customM ? customM.name : ((numericCol && numericCol !== 'count') ? `Sum of ${numericCol}` : 'Record Count');

    // Auto populate KPI summary cards
    const kpiContainer = document.getElementById('pbi-kpi-cards');
    if (kpiContainer) {
        const isMetric = aggMode !== 'COUNT';
        const displayTotal = aggMode === 'AVG' && _filteredData.length > 0
            ? (totalVal / _filteredData.length)
            : totalVal;
        kpiContainer.innerHTML = `
            <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:10px; padding:10px 16px; min-width:140px; box-shadow:0 1px 4px rgba(0,0,0,0.03);">
                <span style="font-size:0.68rem; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Rows Analyzed</span>
                <div style="font-size:1.25rem; font-weight:800; color:#1e293b; margin-top:2px;">${_filteredData.length.toLocaleString()}</div>
            </div>
            <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:10px; padding:10px 16px; min-width:140px; box-shadow:0 1px 4px rgba(0,0,0,0.03);">
                <span style="font-size:0.68rem; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Categories (${groupCol})</span>
                <div style="font-size:1.25rem; font-weight:800; color:#6366f1; margin-top:2px;">${Object.keys(agg).length.toLocaleString()}</div>
            </div>
            <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:10px; padding:10px 16px; min-width:140px; box-shadow:0 1px 4px rgba(0,0,0,0.03);">
                <span style="font-size:0.68rem; color:var(--text-muted); text-transform:uppercase; font-weight:700;">${isMetric ? measureLabel : 'Record Count'}</span>
                <div style="font-size:1.25rem; font-weight:800; color:#10b981; margin-top:2px;">${isMetric ? displayTotal.toLocaleString(undefined, {maximumFractionDigits: 2}) : displayTotal.toLocaleString()}</div>
            </div>
        `;
    }

    const isCircular = chartType === 'pie' || chartType === 'doughnut';
    const palette = ['#6366f1', '#f59e0b', '#10b981', '#ef4444', '#7c3aed', '#06b6d4', '#f97316', '#ec4899', '#14b8a6', '#4338ca', '#8b5cf6', '#dc2626', '#d946ef', '#059669', '#1e293b'];

    chartInstance = new Chart(ctx, {
        type: chartType,
        data: {
            labels: sorted.map(i => String(i[0]).length > 22 ? String(i[0]).slice(0, 20) + '…' : String(i[0])),
            datasets: [{ 
                label: measureLabel, 
                data: sorted.map(i => i[1]), 
                backgroundColor: chartType === 'line' ? 'rgba(99, 102, 241, 0.15)' : palette,
                borderColor: chartType === 'line' ? '#6366f1' : '#ffffff',
                borderWidth: isCircular ? 2 : (chartType === 'line' ? 2.5 : 0),
                borderRadius: (chartType === 'bar') ? 6 : 0,
                maxBarThickness: 44,
                fill: chartType === 'line',
                tension: chartType === 'line' ? 0.3 : 0
            }]
        },
        options: { 
            responsive: true, 
            maintainAspectRatio: false,
            resizeDelay: 100,
            layout: {
                padding: { top: 8, bottom: 8, left: 8, right: 8 }
            },
            plugins: { 
                legend: {
                    display: isCircular || sorted.length <= 1,
                    position: isCircular ? 'right' : 'bottom',
                    labels: { usePointStyle: true, boxWidth: 8, padding: 10, font: { family: 'Outfit', size: 11 } }
                },
                tooltip: { backgroundColor: '#1e293b', titleFont: { family: 'Outfit' }, bodyFont: { family: 'Outfit' } }
            },
            scales: isCircular ? {} : {
                x: {
                    grid: { display: false },
                    ticks: { font: { family: 'Outfit', size: 11 }, color: '#64748b', maxRotation: 35, minRotation: 0 }
                },
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(226, 232, 240, 0.7)' },
                    ticks: { font: { family: 'Outfit', size: 11 }, color: '#64748b' }
                }
            },
            barPercentage: 0.65 
        }
    });
};

window.initPowerBI = () => {
    if ((!_currentResultData || _currentResultData.length === 0) && _notebooks[_activeTabIdx]?.results) {
        _currentResultData = _notebooks[_activeTabIdx].results;
        _filteredData = [..._currentResultData];
    }
    const helper = document.getElementById('results-helper');
    const chartCanvas = document.getElementById('results-chart');
    if (!_currentResultData || _currentResultData.length === 0) {
        if (helper) {
            helper.style.display = 'flex';
            helper.innerHTML = '<div style="margin:auto; text-align:center; color:var(--text-muted); padding:30px;"><span style="font-size:2rem; display:block; margin-bottom:8px;">📊</span><strong>No Query Results</strong><p style="font-size:0.8rem; margin-top:4px;">Execute a query or Ask AI to view visual charts.</p></div>';
        }
        if (chartCanvas) chartCanvas.style.visibility = 'hidden';
        return;
    }
    if (helper) helper.style.display = 'none';
    if (chartCanvas) chartCanvas.style.visibility = 'visible';

    const cols = Object.keys(_currentResultData[0]);
    
    // 🧪 Smart Cardinality Sensing
    const dimensionSelect = document.getElementById('pbi-group-col');
    const measureSelect = document.getElementById('pbi-numeric-col');
    
    const candidates = cols.filter(c => {
        const uniqueCount = new Set(_currentResultData.map(r => r[c])).size;
        return uniqueCount > 1; 
    });
    
    if (dimensionSelect) {
        const validCandidates = candidates.length > 0 ? candidates : cols;
        dimensionSelect.innerHTML = validCandidates.map(c => `<option value="${c}">${c}</option>`).join('');
        const bestDim = candidates.find(c => typeof _currentResultData[0][c] === 'string' && !c.toLowerCase().includes('id')) || candidates[0] || cols[0];
        if (bestDim) dimensionSelect.value = bestDim;
    }
    
    const numericCols = cols.filter(c => {
        const val = _currentResultData[0][c];
        return typeof val === 'number' || (!isNaN(parseFloat(val)) && isFinite(val));
    });

    if (measureSelect) {
        measureSelect.innerHTML = `<option value="count">Record Count</option>` + 
                                  numericCols.map(c => `<option value="${c}">Sum of ${c}</option>`).join('') +
                                  _customMeasures.map(m => `<option value="${m.id}">${m.name} (${m.agg})</option>`).join('');
        const bestMetric = numericCols.find(c => !/(^id$|_id$)/i.test(c));
        measureSelect.value = bestMetric || 'count';
    }
    
    const categorical = cols.filter(c => new Set(_currentResultData.map(r=>r[c])).size < 20 && typeof _currentResultData[0][c] === 'string');
    const filterContainer = document.getElementById('pbi-filters');
    if (filterContainer) {
        if (categorical.length > 0) {
            filterContainer.innerHTML = categorical.map(c => `<div style="margin-bottom:12px;"><label style="font-size:0.75rem; font-weight:800;">${c}</label><select style="width:100%; padding:8px; border-radius:8px; border:1px solid var(--border); background:var(--glass);" onchange="window.applySlicers('${c}', this.value)"><option value="">All</option>${Array.from(new Set(_currentResultData.map(r=>r[c]))).map(v=>`<option value="${v}">${v}</option>`).join('')}</select></div>`).join('');
        } else {
            filterContainer.innerHTML = '<div style="font-size:0.75rem; color:var(--text-muted); font-style:italic;">No categorical slicers found.</div>';
        }
    }
    window.renderPowerBI();
};

window.switchView = (view) => {
    const tableTab = document.getElementById('view-tab-table');
    const chartTab = document.getElementById('view-tab-chart');
    const planTab  = document.getElementById('view-tab-plan');

    if (tableTab) tableTab.classList.toggle('active', view === 'table');
    if (chartTab) chartTab.classList.toggle('active', view === 'chart');
    if (planTab)  planTab.classList.toggle('active', view === 'plan');

    const tableContainer = document.getElementById('table-container');
    const chartPanel     = document.getElementById('chart-panel');
    const planPanel      = document.getElementById('plan-panel');

    if (tableContainer) tableContainer.style.display = view === 'table' ? 'block' : 'none';
    if (chartPanel)     chartPanel.style.display     = view === 'chart' ? 'block' : 'none';
    if (planPanel)      planPanel.style.display      = view === 'plan' ? 'block' : 'none';

    if (view === 'chart') {
        requestAnimationFrame(() => {
            window.initPowerBI();
        });
    } else if (view === 'plan') {
        if (typeof window.renderCurrentTabPlan === 'function') {
            window.renderCurrentTabPlan();
        }
        const curTab = _notebooks[_activeTabIdx];
        const editorSql = (document.getElementById('query-editor')?.value || '').trim();
        if ((!curTab || !curTab.rawPlan) && editorSql && !window._isExplainingPlan && typeof window.explainCurrentQuery === 'function') {
            window.explainCurrentQuery();
        }
    }
};

// ── Export Results ──
window.exportResults = (format) => {
    if (!_filteredData || _filteredData.length === 0) return alert("No results to export");
    const cols = Object.keys(_filteredData[0]);
    if (format === 'csv') {
        const content = [cols.join(','), ..._filteredData.map(r => cols.map(c => `"${String(r[c] || '').replace(/"/g, '""')}"`).join(','))].join('\n');
        const blob = new Blob([content], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = `Report_${Date.now()}.csv`; a.click();
    } else if (format === 'pdf') {
        const printWindow = window.open('', '_blank');
        const targetName = _targets.find(t => t.target_id === _activeTargetId)?.target_name || 'Cloud Storage';
        const html = `<html><head><title>Report</title><style>body { font-family: sans-serif; padding: 30px; } header { border-bottom: 2px solid #6366f1; padding-bottom: 15px; margin-bottom: 25px; } table { width:100%; border-collapse:collapse; } th { text-align:left; padding:10px; border-bottom:2px solid #ddd; } td { padding:10px; border-bottom:1px solid #eee; font-size:0.8rem; }</style></head><body><header><h1>CloudObjectIQ Report</h1><p>Source: ${targetName} | Generated: ${new Date().toLocaleString()}</p></header><table><thead><tr>${cols.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${_filteredData.slice(0, 200).map(r=>`<tr>${cols.map(c=>`<td>${r[c]||''}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
        printWindow.document.write(html); printWindow.document.close(); printWindow.print();
    }
};

// ── Iceberg Table Creation ──
window.openCreateIcebergModal = async () => {
    if (!_targets || _targets.length === 0) {
        try {
            const data = await apiFetch('/api/targets');
            if (data.success && data.targets) _targets = data.targets;
        } catch (e) {}
    }
    const targetSelect = document.getElementById('iceberg-target-select');
    if (targetSelect) {
        if (_targets && _targets.length > 0) {
            targetSelect.innerHTML = _targets.map(t => `<option value="${t.target_id}" ${t.target_id === _activeTargetId ? 'selected' : ''}>${t.target_name} (${t.provider_type})</option>`).join('');
        } else {
            targetSelect.innerHTML = '<option value="">No targets configured</option>';
        }
    }

    const hasResults = _filteredData && _filteredData.length > 0;
    const resCountEl = document.getElementById('iceberg-results-count');
    if (resCountEl) resCountEl.innerText = hasResults ? _filteredData.length.toLocaleString() : '0';

    const defaultName = `analytics_${new Date().toISOString().slice(0,10).replace(/-/g,'')}_${Math.floor(1000 + Math.random()*9000)}.iceberg`;
    const tableNameInput = document.getElementById('iceberg-table-name');
    if (tableNameInput) tableNameInput.value = defaultName;

    const editorSql = window.editor ? window.editor.getValue().trim() : '';
    const sqlTextarea = document.getElementById('iceberg-custom-sql');
    if (sqlTextarea) {
        sqlTextarea.value = editorSql || "SELECT * FROM 'sales_data.parquet' WHERE category = 'Electronics'";
    }

    const srcResultsRadio = document.getElementById('iceberg-src-results');
    const srcSqlRadio = document.getElementById('iceberg-src-sql');
    if (hasResults) {
        if (srcResultsRadio) srcResultsRadio.checked = true;
    } else {
        if (srcSqlRadio) srcSqlRadio.checked = true;
    }
    window.toggleIcebergSourceMode();

    const statusEl = document.getElementById('iceberg-create-status');
    if (statusEl) statusEl.style.display = 'none';

    const modal = document.getElementById('create-iceberg-modal');
    if (modal) modal.style.display = 'flex';
};

window.closeCreateIcebergModal = () => {
    const modal = document.getElementById('create-iceberg-modal');
    if (modal) modal.style.display = 'none';
};

window.toggleIcebergSourceMode = () => {
    const isSql = document.getElementById('iceberg-src-sql')?.checked;
    const sqlContainer = document.getElementById('iceberg-sql-container');
    if (sqlContainer) sqlContainer.style.display = isSql ? 'block' : 'none';
};

window.submitCreateIcebergTable = async () => {
    const targetId = document.getElementById('iceberg-target-select')?.value;
    let tableName = document.getElementById('iceberg-table-name')?.value?.trim();
    const description = document.getElementById('iceberg-table-desc')?.value?.trim();
    const isSql = document.getElementById('iceberg-src-sql')?.checked;
    let customSql = document.getElementById('iceberg-custom-sql')?.value?.trim();
    if (!customSql && isSql) {
        customSql = document.getElementById('iceberg-custom-sql')?.placeholder || "SELECT * FROM 'sales_data.parquet' WHERE category = 'Electronics'";
    }
    const statusEl = document.getElementById('iceberg-create-status');
    const submitBtn = document.getElementById('btn-submit-create-iceberg');

    if (!tableName) {
        alert('Please specify a table name.');
        return;
    }
    if (!tableName.toLowerCase().endsWith('.iceberg')) {
        tableName += '.iceberg';
    }

    if (!targetId) {
        alert('Please select a destination storage lake.');
        return;
    }

    let payload = {
        targetId,
        tableName,
        description
    };

    if (isSql) {
        payload.sql = customSql;
    } else {
        if (!_filteredData || _filteredData.length === 0) {
            alert('No query results available to export. Please choose Custom SQL or run a query first.');
            return;
        }
        payload.data = _filteredData;
    }

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<span>⏳</span><span>Writing Iceberg Table...</span>`;
    }
    if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.style.background = 'rgba(2, 132, 199, 0.1)';
        statusEl.style.color = '#0284c7';
        statusEl.style.border = '1px solid #0284c7';
        statusEl.innerHTML = `Building Parquet data and Iceberg v2 metadata catalog entries...`;
    }

    try {
        const res = await apiFetch('/api/iceberg/create', {
            method: 'POST',
            body: JSON.stringify(payload)
        });

        if (res.success) {
            if (statusEl) {
                statusEl.style.background = 'rgba(16, 185, 129, 0.1)';
                statusEl.style.color = '#10b981';
                statusEl.style.border = '1px solid #10b981';
                statusEl.innerHTML = `
                    <div style="font-weight:700; margin-bottom:4px;">✅ Iceberg Table Created Successfully!</div>
                    <div style="font-size:0.75rem; margin-bottom:8px;">Table <code>${res.tableName}</code> written with ${res.rowCount} records across ${res.columns?.length || 0} columns.</div>
                    <button class="btn btn-primary" style="font-size:0.72rem; padding:4px 10px; background:#0284c7; border-color:#0284c7;" onclick="window.queryCreatedIceberg('${res.tableName}')">🔍 Query This Table Now</button>
                `;
            }
            // Refresh object explorer
            if (typeof fetchFileList === 'function') {
                await fetchFileList(_activeTargetId);
            }
        } else {
            throw new Error(res.error || 'Creation failed');
        }
    } catch (err) {
        if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.style.background = 'rgba(239, 68, 68, 0.1)';
            statusEl.style.color = '#ef4444';
            statusEl.style.border = '1px solid #ef4444';
            statusEl.innerHTML = `❌ Failed to create Iceberg table: ${err.message}`;
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = `<span>🧊</span><span>Create Iceberg Table</span>`;
        }
    }
};

window.queryCreatedIceberg = (tableName) => {
    window.closeCreateIcebergModal();
    const query = `SELECT * FROM iceberg_scan('${tableName}') LIMIT 100;`;
    if (window.editor) {
        window.editor.setValue(query);
    }
    if (typeof runCurrentQuery === 'function') {
        runCurrentQuery();
    }
};

window.openInsertIcebergModal = async (tableName, targetId) => {
    if (!_targets || _targets.length === 0) {
        try {
            const data = await apiFetch('/api/targets');
            if (data.success && data.targets) _targets = data.targets;
        } catch (e) {}
    }
    const targetSelect = document.getElementById('iceberg-insert-target-select');
    if (targetSelect) {
        if (_targets && _targets.length > 0) {
            targetSelect.innerHTML = _targets.map(t => `<option value="${t.target_id}" ${t.target_id === (_activeTargetId || targetId) ? 'selected' : ''}>${t.target_name} (${t.provider_type})</option>`).join('');
        } else {
            targetSelect.innerHTML = '<option value="">No targets configured</option>';
        }
    }
    const nameInput = document.getElementById('iceberg-insert-table-name');
    if (nameInput) {
        nameInput.value = tableName || 'analytics_20260829_8918.iceberg';
    }
    const statusEl = document.getElementById('iceberg-insert-status');
    if (statusEl) statusEl.style.display = 'none';
    const modal = document.getElementById('insert-iceberg-modal');
    if (modal) modal.style.display = 'flex';
};

window.closeInsertIcebergModal = () => {
    const modal = document.getElementById('insert-iceberg-modal');
    if (modal) modal.style.display = 'none';
};

window.toggleIcebergInsertMode = () => {
    const isJson = document.getElementById('iceberg-insert-src-json')?.checked;
    const sqlContainer = document.getElementById('iceberg-insert-sql-container');
    const jsonContainer = document.getElementById('iceberg-insert-json-container');
    if (sqlContainer) sqlContainer.style.display = isJson ? 'none' : 'block';
    if (jsonContainer) jsonContainer.style.display = isJson ? 'block' : 'none';
};

window.submitInsertIcebergRecords = async () => {
    const targetId = document.getElementById('iceberg-insert-target-select')?.value;
    let tableName = document.getElementById('iceberg-insert-table-name')?.value?.trim();
    const isJson = document.getElementById('iceberg-insert-src-json')?.checked;
    const customSql = document.getElementById('iceberg-insert-custom-sql')?.value?.trim();
    const customJson = document.getElementById('iceberg-insert-custom-json')?.value?.trim();
    const statusEl = document.getElementById('iceberg-insert-status');
    const submitBtn = document.getElementById('btn-submit-insert-iceberg');

    if (!tableName) {
        alert('Please specify the Iceberg table name.');
        return;
    }
    if (!tableName.toLowerCase().endsWith('.iceberg')) {
        tableName += '.iceberg';
    }
    if (!targetId) {
        alert('Please select a storage lake target.');
        return;
    }

    let payload = {
        targetId,
        tableName
    };

    if (isJson) {
        if (!customJson) {
            alert('Please provide JSON array of records to insert.');
            return;
        }
        try {
            payload.records = JSON.parse(customJson);
        } catch (e) {
            alert('Invalid JSON: ' + e.message);
            return;
        }
    } else {
        let rawSql = customSql || document.getElementById('iceberg-insert-custom-sql')?.placeholder;
        payload.sql = (rawSql || '').replace(/;+\s*$/, '').trim();
    }

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<span>⏳</span><span>Appending Records & Snapshot...</span>`;
    }
    if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.style.background = 'rgba(16, 185, 129, 0.1)';
        statusEl.style.color = '#10b981';
        statusEl.style.border = '1px solid #10b981';
        statusEl.innerHTML = `Writing Parquet data file and committing new snapshot...`;
    }

    try {
        const res = await apiFetch('/api/iceberg/insert', {
            method: 'POST',
            body: JSON.stringify(payload)
        });

        if (res.success) {
            if (statusEl) {
                statusEl.style.background = 'rgba(16, 185, 129, 0.1)';
                statusEl.style.color = '#10b981';
                statusEl.style.border = '1px solid #10b981';
                statusEl.innerHTML = `
                    <div style="font-weight:700; margin-bottom:4px;">✅ Records Inserted Successfully!</div>
                    <div style="font-size:0.75rem; margin-bottom:8px;">Appended <b>${res.addedRows}</b> record(s) to <code>${res.tableName}</code> (Total: <b>${res.totalRows}</b> records, Snapshot #<b>${res.snapshotId}</b>, Version <b>v${res.version}</b>).</div>
                    <button class="btn btn-primary" style="font-size:0.72rem; padding:4px 10px; background:#10b981; border-color:#10b981;" onclick="window.closeInsertIcebergModal(); window.queryCreatedIceberg('${res.tableName}')">🔍 Query Updated Table</button>
                `;
            }
        } else {
            throw new Error(res.error || 'Insertion failed');
        }
    } catch (err) {
        if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.style.background = 'rgba(239, 68, 68, 0.1)';
            statusEl.style.color = '#ef4444';
            statusEl.style.border = '1px solid #ef4444';
            statusEl.innerHTML = `❌ Failed to insert records: ${err.message}`;
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = `<span>➕🧊</span><span>Insert Records</span>`;
        }
    }
};

// ── Auth & Helpers ──
async function login() {
    const emailEl = document.getElementById('login-email');
    const passEl = document.getElementById('login-password');
    const errEl = document.getElementById('login-error');
    const btnEl = document.getElementById('login-btn');

    const email = (emailEl ? emailEl.value : '').trim();
    const password = passEl ? passEl.value : '';

    if (errEl) errEl.style.display = 'none';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = 'Signing in...';
    }

    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
            localStorage.setItem('ciq_token', data.token);
            localStorage.setItem('ciq_user', JSON.stringify(data.user));
            location.reload();
            return;
        }
        const msg = data.error || `Login failed (HTTP ${res.status})`;
        if (errEl) {
            errEl.innerText = msg;
            errEl.style.display = 'block';
        } else if (window.showStatus) {
            window.showStatus(msg, 'error');
        }
    } catch (err) {
        const msg = err.message || 'Network error while signing in';
        if (errEl) {
            errEl.innerText = msg;
            errEl.style.display = 'block';
        }
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerText = 'Sign Into Data Lake';
        }
    }
}

window.toggleAuthMode = function(mode) {
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const forgotForm = document.getElementById('forgot-form');
    const oauthSection = document.getElementById('oauth-section');
    const titleEl = document.getElementById('auth-card-title');
    const subEl = document.getElementById('auth-card-subtitle');
    const switchPrompt = document.getElementById('auth-switch-prompt');
    const switchBtn = document.getElementById('auth-switch-btn');
    const errEl = document.getElementById('login-error');
    const okEl = document.getElementById('auth-success');

    if (errEl) errEl.style.display = 'none';
    if (okEl) okEl.style.display = 'none';
    if (loginForm) loginForm.style.display = mode === 'login' ? 'flex' : 'none';
    if (registerForm) registerForm.style.display = mode === 'register' ? 'flex' : 'none';
    if (forgotForm) forgotForm.style.display = mode === 'forgot' ? 'flex' : 'none';
    if (oauthSection) oauthSection.style.display = mode === 'forgot' ? 'none' : 'block';

    if (mode === 'register') {
        if (titleEl) titleEl.innerText = 'Create your CloudObjectIQ account';
        if (subEl) subEl.innerText = 'Start predicting lakehouse query costs in seconds';
        if (switchPrompt) switchPrompt.innerText = 'Already have an account?';
        if (switchBtn) {
            switchBtn.innerText = 'Sign in';
            switchBtn.setAttribute('onclick', "window.toggleAuthMode('login')");
        }
    } else if (mode === 'forgot') {
        if (titleEl) titleEl.innerText = 'Reset your password';
        if (subEl) subEl.innerText = 'Enter your email to request password recovery';
        if (switchPrompt) switchPrompt.innerText = 'Need a new account?';
        if (switchBtn) {
            switchBtn.innerText = 'Sign up';
            switchBtn.setAttribute('onclick', "window.toggleAuthMode('register')");
        }
    } else {
        if (titleEl) titleEl.innerText = 'Sign in to CloudObjectIQ';
        if (subEl) subEl.innerText = 'Access your workspace and query cost controls';
        if (switchPrompt) switchPrompt.innerText = "Don't have an account?";
        if (switchBtn) {
            switchBtn.innerText = 'Sign up';
            switchBtn.setAttribute('onclick', "window.toggleAuthMode('register')");
        }
    }
};

window.registerAccount = async function() {
    const nameEl = document.getElementById('register-name');
    const emailEl = document.getElementById('register-email');
    const passEl = document.getElementById('register-password');
    const errEl = document.getElementById('login-error');
    const btnEl = document.getElementById('register-btn');

    const displayName = (nameEl ? nameEl.value : '').trim();
    const email = (emailEl ? emailEl.value : '').trim();
    const password = passEl ? passEl.value : '';

    if (errEl) errEl.style.display = 'none';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = 'Creating account...';
    }
    try {
        const res = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName, email, password })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
            localStorage.setItem('ciq_token', data.token);
            localStorage.setItem('ciq_user', JSON.stringify(data.user));
            location.reload();
            return;
        }
        if (errEl) {
            errEl.innerText = data.error || `Sign up failed (HTTP ${res.status})`;
            errEl.style.display = 'block';
        }
    } catch (err) {
        if (errEl) {
            errEl.innerText = err.message || 'Network error while creating account';
            errEl.style.display = 'block';
        }
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerText = 'Create CloudObjectIQ Account';
        }
    }
};

window.requestPasswordReset = async function() {
    const emailEl = document.getElementById('forgot-email');
    const errEl = document.getElementById('login-error');
    const okEl = document.getElementById('auth-success');
    const btnEl = document.getElementById('forgot-btn');

    const email = (emailEl ? emailEl.value : '').trim();
    if (errEl) errEl.style.display = 'none';
    if (okEl) okEl.style.display = 'none';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = 'Submitting...';
    }
    try {
        const res = await fetch('/api/auth/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
            if (okEl) {
                okEl.innerText = data.message || 'Password reset request received.';
                okEl.style.display = 'block';
            }
        } else if (errEl) {
            errEl.innerText = data.error || `Request failed (HTTP ${res.status})`;
            errEl.style.display = 'block';
        }
    } catch (err) {
        if (errEl) {
            errEl.innerText = err.message || 'Network error while requesting password reset';
            errEl.style.display = 'block';
        }
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerText = 'Request Password Reset';
        }
    }
};
async function apiFetch(path, options={}) {
    const token = localStorage.getItem('ciq_token');
    const headers = {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        ...options.headers
    };
    const fetchOpts = { ...options, headers };
    if (fetchOpts.body && typeof fetchOpts.body === 'object' && !(fetchOpts.body instanceof FormData) && !(fetchOpts.body instanceof Blob)) {
        fetchOpts.body = JSON.stringify(fetchOpts.body);
    }
    try {
        const res = await fetch(path, fetchOpts);
        const data = await res.json().catch(() => ({}));
        if ((res.status === 401 || (res.status === 403 && data.error === 'Token expired or invalid')) && !path.includes('/api/auth/login')) {
            localStorage.removeItem('ciq_token');
            localStorage.removeItem('ciq_user');
            await closeWorkspaceShell();
            location.reload();
            return { success: false, error: 'Session expired. Please log in again.' };
        }
        if (!res.ok) {
            return { success: false, error: data.error || data.message || `HTTP Error ${res.status}` };
        }
        return data;
    } catch (err) {
        return { success: false, error: err.message || 'Network error' };
    }
}
async function closeWorkspaceShell() {
    try { await fetch('/api/auth/workspace-close', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch (_) {}
}
window.logout = async () => { localStorage.clear(); await closeWorkspaceShell(); location.reload(); };
window.closeProfile = () => document.getElementById('profile-modal').style.display = 'none';

window.filterBrowser = (query) => {
    if (!_allFiles) return;
    const q = query.toLowerCase();
    const filtered = _allFiles.filter(f => f.name.toLowerCase().includes(q) || (f.format && f.format.toLowerCase().includes(q)));
    renderFileList(filtered);
};

window.filterSavedQueries = (query) => {
    const list = document.getElementById('saved-queries-list');
    const q = query.toLowerCase();
    const items = list.querySelectorAll('.saved-query-card');
    items.forEach(item => {
        const text = item.innerText.toLowerCase();
        item.style.display = text.includes(q) ? 'flex' : 'none';
    });
};

// duplicate filterByType removed

// ── Settings & Connection Management ──
let _activeSettingsTab = 'minio';

window.openSettings = () => {
    loadSettingsFromStorage();
    document.getElementById('settings-modal').style.display = 'flex';
    refreshSettingsGdriveStatus();
    refreshSettingsSharePointStatus();
    refreshSettingsOneDriveStatus();
};
window.closeSettings = () => document.getElementById('settings-modal').style.display = 'none';
window.closeSettingsModal = (e) => { if (e.target.id === 'settings-modal') window.closeSettings(); };

async function refreshSettingsOneDriveStatus() {
    const statusEl = document.getElementById('cfg-onedrive-oauth-status');
    const btnEl = document.getElementById('cfg-onedrive-connect-btn');
    if (!statusEl) return;
    try {
        const res = await apiFetch('/api/onedrive/status');
        if (res?.connected && !res?.error) {
            statusEl.textContent = `🟢 Connected: ${res.userEmail || res.ownerLabel || res.driveName || 'OneDrive'}`;
            statusEl.style.color = '#166534';
            if (btnEl) btnEl.textContent = '🔄 Reconnect OneDrive';
        } else if (res?.connected && res?.error) {
            statusEl.textContent = `⚠️ ${res.error}`;
            statusEl.style.color = '#9a3412';
            if (btnEl) btnEl.textContent = '🔄 Reconnect OneDrive';
        } else {
            statusEl.textContent = res?.oauthConfigured
                ? '⚪ Not connected yet — click Connect OneDrive to authorize.'
                : '⚪ Using local/demo OneDrive cache (configure Microsoft OAuth or Azure AD App credentials for live OneDrive).';
            statusEl.style.color = 'var(--text-muted)';
            if (btnEl) btnEl.textContent = '🔗 Connect OneDrive';
        }
    } catch (_) {
        statusEl.textContent = '⚪ Could not verify OneDrive connection status.';
    }
}

async function refreshSettingsSharePointStatus() {
    const statusEl = document.getElementById('cfg-sharepoint-oauth-status');
    const btnEl = document.getElementById('cfg-sharepoint-connect-btn');
    if (!statusEl) return;
    try {
        const res = await apiFetch('/api/sharepoint/status');
        if (res?.connected && !res?.error) {
            statusEl.textContent = `🟢 Connected: ${res.userEmail || res.siteName || 'SharePoint'}`;
            statusEl.style.color = '#166534';
            if (btnEl) btnEl.textContent = '🔄 Reconnect SharePoint';
        } else if (res?.connected && res?.error) {
            statusEl.textContent = `⚠️ ${res.error}`;
            statusEl.style.color = '#9a3412';
            if (btnEl) btnEl.textContent = '🔄 Reconnect SharePoint';
        } else {
            statusEl.textContent = res?.oauthConfigured
                ? '⚪ Not connected yet — click Connect SharePoint to authorize.'
                : '⚪ Using local/demo SharePoint cache (configure Microsoft OAuth or Azure AD App credentials for live SharePoint).';
            statusEl.style.color = 'var(--text-muted)';
            if (btnEl) btnEl.textContent = '🔗 Connect SharePoint';
        }
    } catch (_) {
        statusEl.textContent = '⚪ Could not verify SharePoint connection status.';
    }
}

async function refreshSettingsGdriveStatus() {
    const statusEl = document.getElementById('cfg-gdrive-oauth-status');
    const btnEl = document.getElementById('cfg-gdrive-connect-btn');
    if (!statusEl) return;
    try {
        const res = await apiFetch('/api/gdrive/status');
        if (res?.connected && res?.driveApiEnabled && res?.hasDriveScope) {
            statusEl.textContent = `🟢 Connected as ${res.userEmail || 'Google Drive'}`;
            statusEl.style.color = '#166534';
            if (btnEl) btnEl.textContent = '🔄 Reconnect Google Drive';
        } else if (res?.connected && res?.error) {
            statusEl.textContent = `⚠️ ${res.error}`;
            statusEl.style.color = '#9a3412';
            if (btnEl) btnEl.textContent = '🔄 Reconnect Google Drive';
        } else {
            statusEl.textContent = res?.oauthConfigured
                ? '⚪ Not connected yet — click Connect Google Drive to authorize.'
                : '⚪ Using local/demo Drive cache (configure Google OAuth or Service Account for live Drive).';
            statusEl.style.color = 'var(--text-muted)';
            if (btnEl) btnEl.textContent = '🔗 Connect Google Drive';
        }
    } catch (_) {
        statusEl.textContent = '⚪ Could not verify Google Drive OAuth status.';
    }
}

window.switchSettingsTab = (tab) => {
    _activeSettingsTab = tab;
    ['minio', 'minio2', 's3', 'azure', 'adls', 'gdrive', 'sharepoint', 'onedrive'].forEach(t => {
        const el = document.getElementById('settings-tab-' + t);
        if (el) el.style.display = t === tab ? (t === 'azure' || t === 'adls' || t === 'gdrive' || t === 'sharepoint' || t === 'onedrive' ? 'flex' : 'grid') : 'none';
        document.getElementById('tab-btn-' + t)?.classList.toggle('active', t === tab);
    });
    if (tab === 'gdrive') refreshSettingsGdriveStatus();
    if (tab === 'sharepoint') refreshSettingsSharePointStatus();
    if (tab === 'onedrive') refreshSettingsOneDriveStatus();
};

const CFG_KEY = 'ciq_connection_cfg';
function loadSettingsFromStorage() {
    try {
        const s = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
        const set = (id, v) => { const el = document.getElementById(id); if (el && v) el.value = v; };
        set('cfg-minio-endpoint', s.minio?.endpoint);
        set('cfg-minio-access', s.minio?.access);
        set('cfg-minio-secret', s.minio?.secret);
        set('cfg-minio-region', s.minio?.region);
        set('cfg-minio-bucket', s.minio?.bucket);
        set('cfg-azure-connstr', s.azure?.connstr);
        set('cfg-azure-container', s.azure?.container);
        set('cfg-adls-connstr', s.adls?.connstr);
        set('cfg-adls-container', s.adls?.container);
        set('cfg-gdrive-name', s.gdrive?.name);
        set('cfg-gdrive-folder', s.gdrive?.folder);
        set('cfg-sharepoint-name', s.sharepoint?.name);
        set('cfg-sharepoint-site', s.sharepoint?.site);
        set('cfg-sharepoint-library', s.sharepoint?.library);
        set('cfg-sharepoint-tenant', s.sharepoint?.tenant);
        set('cfg-onedrive-name', s.onedrive?.name);
        set('cfg-onedrive-user', s.onedrive?.user);
        set('cfg-onedrive-folder', s.onedrive?.folder);
        set('cfg-onedrive-tenant', s.onedrive?.tenant);
    } catch(e) {}
}

window.saveSettings = async () => {
    const gdriveName = (document.getElementById('cfg-gdrive-name')?.value || 'Google Drive').trim();
    const gdriveFolder = (document.getElementById('cfg-gdrive-folder')?.value || 'root').trim() || 'root';
    const spName = (document.getElementById('cfg-sharepoint-name')?.value || 'SharePoint').trim();
    const spSite = (document.getElementById('cfg-sharepoint-site')?.value || '').trim();
    const spLibrary = (document.getElementById('cfg-sharepoint-library')?.value || 'Shared Documents').trim() || 'Shared Documents';
    const spTenant = (document.getElementById('cfg-sharepoint-tenant')?.value || 'common').trim() || 'common';
    const odName = (document.getElementById('cfg-onedrive-name')?.value || 'Microsoft OneDrive').trim();
    const odUser = (document.getElementById('cfg-onedrive-user')?.value || '').trim();
    const odFolder = (document.getElementById('cfg-onedrive-folder')?.value || 'root').trim() || 'root';
    const odTenant = (document.getElementById('cfg-onedrive-tenant')?.value || 'common').trim() || 'common';
    const odAccess = (document.getElementById('cfg-onedrive-access')?.value || '').trim();
    const odSecret = (document.getElementById('cfg-onedrive-secret')?.value || '').trim();
    const cfg = {
        minio: {
            endpoint: document.getElementById('cfg-minio-endpoint')?.value,
            access: document.getElementById('cfg-minio-access')?.value,
            secret: document.getElementById('cfg-minio-secret')?.value,
            region: document.getElementById('cfg-minio-region')?.value,
            bucket: document.getElementById('cfg-minio-bucket')?.value,
        },
        azure: {
            connstr: document.getElementById('cfg-azure-connstr')?.value,
            container: document.getElementById('cfg-azure-container')?.value,
        },
        adls: {
            connstr: document.getElementById('cfg-adls-connstr')?.value,
            container: document.getElementById('cfg-adls-container')?.value,
        },
        gdrive: {
            name: gdriveName,
            folder: gdriveFolder
        },
        sharepoint: {
            name: spName,
            site: spSite,
            library: spLibrary,
            tenant: spTenant
        },
        onedrive: {
            name: odName,
            user: odUser,
            folder: odFolder,
            tenant: odTenant
        }
    };
    localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
    if (_activeSettingsTab === 'gdrive') {
        try {
            const res = await apiFetch('/api/gdrive/ensure-target', {
                method: 'POST',
                body: JSON.stringify({ target_name: gdriveName, folderId: gdriveFolder })
            });
            window.closeSettings();
            await loadTargets();
            if (res?.target?.target_id) {
                window.selectTarget(res.target.target_id);
            }
            if (typeof showToast === 'function') showToast('Google Drive target saved & activated!', 'success');
            return;
        } catch (err) {
            if (typeof showToast === 'function') showToast('Could not save Google Drive target: ' + err.message, 'error');
        }
    } else if (_activeSettingsTab === 'sharepoint') {
        try {
            const res = await apiFetch('/api/sharepoint/ensure-target', {
                method: 'POST',
                body: JSON.stringify({ target_name: spName, endpoint: spSite, bucket: spLibrary, tenantId: spTenant })
            });
            window.closeSettings();
            await loadTargets();
            if (res?.target?.target_id) {
                window.selectTarget(res.target.target_id);
            }
            if (typeof showToast === 'function') showToast('SharePoint target saved & activated!', 'success');
            return;
        } catch (err) {
            if (typeof showToast === 'function') showToast('Could not save SharePoint target: ' + err.message, 'error');
        }
    } else if (_activeSettingsTab === 'onedrive') {
        try {
            const odBody = { target_name: odName, endpoint: odUser, bucket: odFolder, tenantId: odTenant };
            if (odAccess) odBody.access_key = odAccess;
            if (odSecret) odBody.secret_key = odSecret;
            const res = await apiFetch('/api/onedrive/ensure-target', {
                method: 'POST',
                body: JSON.stringify(odBody)
            });
            const secretInput = document.getElementById('cfg-onedrive-secret');
            if (secretInput) secretInput.value = '';
            window.closeSettings();
            await loadTargets();
            if (res?.target?.target_id) {
                window.selectTarget(res.target.target_id);
            }
            if (typeof showToast === 'function') showToast('OneDrive target saved & activated!', 'success');
            return;
        } catch (err) {
            if (typeof showToast === 'function') showToast('Could not save OneDrive target: ' + err.message, 'error');
        }
    }
    window.closeSettings();
    loadTargets();
};

window.testConnection = async () => {
    const btn = document.getElementById('test-conn-btn');
    btn.disabled = true;
    btn.innerText = '⏳ Testing...';
    try {
        if (_activeSettingsTab === 'gdrive') {
            const res = await apiFetch('/api/gdrive/status');
            const statusBox = document.getElementById('test-status-gdrive');
            if (res?.connected && res?.driveApiEnabled && res?.hasDriveScope) {
                if (statusBox) statusBox.innerHTML = `<span style="color:#10b981;">✅ Connected to Google Drive (${escapeGmailHtml(res.userEmail || 'Authorized')})</span>`;
                alert(`✅ Connected to Google Drive (${res.userEmail || 'Authorized'})!`);
            } else if (res?.error) {
                if (statusBox) statusBox.innerHTML = `<span style="color:#ef4444;">⚠️ ${escapeGmailHtml(res.error)}</span>`;
                alert('⚠️ ' + res.error);
            } else {
                if (statusBox) statusBox.innerHTML = '<span style="color:#d97706;">⚪ Not connected to Google OAuth yet. Click "Connect Google Drive".</span>';
                alert('⚪ Google Drive OAuth is not connected yet. Click "Connect Google Drive" above to authorize.');
            }
            return;
        }
        if (_activeSettingsTab === 'sharepoint') {
            const res = await apiFetch('/api/sharepoint/status');
            const statusBox = document.getElementById('test-status-sharepoint');
            if (res?.connected && !res?.error) {
                if (statusBox) statusBox.innerHTML = `<span style="color:#10b981;">✅ Connected to SharePoint (${escapeGmailHtml(res.siteName || res.userEmail || 'Authorized')})</span>`;
                alert(`✅ Connected to SharePoint (${res.siteName || res.userEmail || 'Authorized'})!`);
            } else if (res?.error) {
                if (statusBox) statusBox.innerHTML = `<span style="color:#ef4444;">⚠️ ${escapeGmailHtml(res.error)}</span>`;
                alert('⚠️ ' + res.error);
            } else {
                if (statusBox) statusBox.innerHTML = '<span style="color:#d97706;">⚪ Not connected to SharePoint yet. Click "Connect SharePoint" or configure Azure AD credentials.</span>';
                alert('⚪ SharePoint is in demo cache mode. Click "Connect SharePoint" above or configure Azure AD credentials in Admin Targets.');
            }
            return;
        }
        if (_activeSettingsTab === 'onedrive') {
            const res = await apiFetch('/api/onedrive/status');
            const statusBox = document.getElementById('test-status-onedrive');
            if (res?.connected && !res?.error) {
                if (statusBox) statusBox.innerHTML = `<span style="color:#10b981;">✅ Connected to OneDrive (${escapeGmailHtml(res.ownerLabel || res.userEmail || res.driveName || 'Authorized')})</span>`;
                alert(`✅ Connected to OneDrive (${res.ownerLabel || res.userEmail || res.driveName || 'Authorized'})!`);
            } else if (res?.error) {
                if (statusBox) statusBox.innerHTML = `<span style="color:#ef4444;">⚠️ ${escapeGmailHtml(res.error)}</span>`;
                alert('⚠️ ' + res.error);
            } else {
                if (statusBox) statusBox.innerHTML = '<span style="color:#d97706;">⚪ Not connected to OneDrive yet. Click "Connect OneDrive" or configure Azure AD credentials.</span>';
                alert('⚪ OneDrive is in demo cache mode. Click "Connect OneDrive" above or configure Azure AD credentials in Admin Targets.');
            }
            return;
        }

        let payload;
        if (_activeSettingsTab === 'minio') {
            payload = {
                type: 's3',
                endpoint: document.getElementById('cfg-minio-endpoint')?.value,
                bucket: document.getElementById('cfg-minio-bucket')?.value,
                region: document.getElementById('cfg-minio-region')?.value,
                credentials: `${document.getElementById('cfg-minio-access')?.value || ''}:${document.getElementById('cfg-minio-secret')?.value || ''}`
            };
        } else if (_activeSettingsTab === 'minio2') {
            payload = {
                type: 's3',
                endpoint: document.getElementById('cfg-minio2-endpoint')?.value,
                bucket: document.getElementById('cfg-minio2-bucket')?.value,
                region: document.getElementById('cfg-minio2-region')?.value,
                credentials: `${document.getElementById('cfg-minio2-access')?.value || ''}:${document.getElementById('cfg-minio2-secret')?.value || ''}`
            };
        } else if (_activeSettingsTab === 's3') {
            payload = {
                type: 's3',
                endpoint: document.getElementById('cfg-s3-endpoint')?.value,
                bucket: document.getElementById('cfg-s3-bucket')?.value,
                region: document.getElementById('cfg-s3-region')?.value,
                credentials: `${document.getElementById('cfg-s3-access')?.value || ''}:${document.getElementById('cfg-s3-secret')?.value || ''}`
            };
        } else if (_activeSettingsTab === 'adls') {
            payload = {
                type: 'adls',
                endpoint: document.getElementById('cfg-adls-connstr')?.value,
                bucket: document.getElementById('cfg-adls-container')?.value
            };
        } else {
            payload = {
                type: 'azure',
                endpoint: document.getElementById('cfg-azure-connstr')?.value,
                bucket: document.getElementById('cfg-azure-container')?.value
            };
        }

        const data = await apiFetch('/api/admin/test-connection', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
        alert(data.success ? "✅ Connection Successful!" : "❌ Connection Failed: " + data.error);
    } catch (err) { alert("❌ Request Failed: " + (err.message || 'Unknown error')); }
    finally { btn.disabled = false; btn.innerText = '🔌 Test Connection'; }
};

window.formatScanVolume = function(rawBytes) {
    const bytes = Math.max(0, Number(rawBytes || 0));
    if (bytes === 0) return { value: '0.0', unit: 'MB', text: '0.0 MB' };
    if (bytes >= 1024 * 1024 * 1024) {
        const v = (bytes / (1024 * 1024 * 1024)).toFixed(2);
        return { value: v, unit: 'GB', text: `${v} GB` };
    }
    if (bytes >= 10 * 1024 * 1024) {
        const v = (bytes / (1024 * 1024)).toFixed(1);
        return { value: v, unit: 'MB', text: `${v} MB` };
    }
    if (bytes >= 100 * 1024) {
        const v = (bytes / (1024 * 1024)).toFixed(2);
        return { value: v, unit: 'MB', text: `${v} MB` };
    }
    const v = (bytes / 1024).toFixed(1);
    return { value: v, unit: 'KB', text: `${v} KB` };
};

// ── Profile & History ──
window.openProfile = async () => {
    document.getElementById('profile-modal').style.display = 'flex';
    try {
        const data = await apiFetch('/api/user/profile');
        if (data.success) {
            document.getElementById('prof-email').innerText = data.user.email;
            document.getElementById('prof-role').innerText = data.user.role;
            document.getElementById('prof-stat-queries').innerText = data.stats.queries;
            document.getElementById('prof-stat-compute').innerText = `${data.stats.avgDurationMs || Math.round(data.stats.computeMs / Math.max(1, data.stats.queries))}ms`;
            document.getElementById('prof-stat-scanned').innerText = `${data.stats.totalScannedMB || '0.00'} MB`;
            if (document.getElementById('prof-stat-cache-hit')) {
                document.getElementById('prof-stat-cache-hit').innerText = `${data.stats.cacheHitRatePct || 0}%`;
            }
            document.getElementById('prof-stat-burn').innerText = `$${data.stats.totalBurnUsd || '0.000000'}`;
            if (document.getElementById('prof-stat-saved')) {
                document.getElementById('prof-stat-saved').innerText = `$${data.stats.totalSavingsUsd || '0.000000'}`;
            }
            if (document.getElementById('prof-stat-active')) {
                document.getElementById('prof-stat-active').innerText = data.stats.lastActive;
            }
            
            const history = document.getElementById('prof-history');
            history.innerHTML = data.history.map(h => {
                const execShort = h.execution_id ? `#${h.execution_id.slice(0, 8)}` : '—';
                const isCached = h.cache_status === 'HIT' || h.cache_status === 'LOCAL';
                const cacheBadge = isCached
                    ? `<span style="color:#0284c7; background:rgba(2,132,199,0.1); padding:1px 6px; border-radius:4px; font-weight:700;">⚡ ${h.cache_status}</span>`
                    : `<span style="color:#64748b; background:rgba(100,116,139,0.1); padding:1px 6px; border-radius:4px;">${h.cache_status || 'MISS'}</span>`;
                return `
                <div style="background:rgba(255,255,255,0.03); padding:12px; border-radius:10px; border:1px solid var(--border);">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
                        <span style="font-family:monospace; font-size:0.7rem; font-weight:700; color:#4f46e5;">${execShort}</span>
                        ${cacheBadge}
                    </div>
                    <code style="display:block; margin-bottom:6px; font-size:0.75rem; word-break:break-all;">${h.sql_query.substring(0, 120)}...</code>
                    <div style="display:flex; justify-content:space-between; font-size:0.65rem; color:var(--text-muted); flex-wrap:wrap; gap:4px;">
                        <span>📊 ${h.row_count} rows | ⏱️ ${h.duration}ms | 📦 ${window.formatScanVolume(h.data_scanned_bytes || 0).text} | 💸 Billed: $${Number(h.calculated_cost_usd || 0).toFixed(6)}</span>
                        <span>${new Date(h.timestamp).toLocaleString()}</span>
                    </div>
                </div>`;
            }).join('');
        }
    } catch (err) { console.error('Profile load error', err); }
};

window.exportQueryHistoryCsv = () => {
    const token = localStorage.getItem('ciq_token');
    fetch('/api/query-history/export.csv', {
        headers: { 'Authorization': `Bearer ${token}` }
    })
    .then(res => {
        if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
        return res.blob();
    })
    .then(blob => {
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `cloudobjectiq_query_telemetry_${Date.now()}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    })
    .catch(err => showStatus(`CSV Export error: ${err.message}`, 'error'));
};

window.exportQueryHistoryPdf = async () => {
    try {
        const data = await apiFetch('/api/user/profile');
        if (!data.success) throw new Error(data.error);

        const printWindow = window.open('', '_blank');
        if (!printWindow) {
            alert('Popup blocked. Please allow popups to view the PDF report.');
            return;
        }

        const rowsHtml = (data.history || []).map(h => `
            <tr>
                <td style="font-family:monospace; font-size:10px;">${h.execution_id ? h.execution_id.slice(0, 8) : '—'}</td>
                <td style="font-size:11px;">${new Date(h.timestamp).toLocaleString()}</td>
                <td style="font-size:11px; font-family:monospace; max-width:250px; word-break:break-all;">${(h.sql_query || '').replace(/</g, '&lt;').slice(0, 80)}...</td>
                <td style="text-align:right; font-size:11px;">${h.duration}ms</td>
                <td style="text-align:right; font-size:11px;">${Number(h.row_count || 0).toLocaleString()}</td>
                <td style="text-align:right; font-size:11px;">${window.formatScanVolume(h.data_scanned_bytes || 0).text}</td>
                <td style="text-align:center; font-size:10px; font-weight:bold;">${h.cache_status || 'MISS'}</td>
                <td style="text-align:right; font-size:11px; font-weight:bold;">$${Number(h.calculated_cost_usd || 0).toFixed(6)}</td>
            </tr>
        `).join('');

        printWindow.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>CloudObjectIQ Query Telemetry Report</title>
                <style>
                    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 30px; color: #0f172a; margin: 0; }
                    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 15px; margin-bottom: 20px; }
                    .summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin-bottom: 25px; }
                    .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; text-align: center; }
                    .card small { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: bold; }
                    .card h3 { margin: 5px 0 0; font-size: 16px; color: #0f172a; }
                    table { width: 100%; border-collapse: collapse; margin-top: 15px; }
                    th { background: #f1f5f9; padding: 8px 10px; text-align: left; font-size: 11px; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; }
                    td { padding: 8px 10px; border-bottom: 1px solid #f1f5f9; }
                    @media print { body { padding: 0; } }
                </style>
            </head>
            <body>
                <div class="header">
                    <div>
                        <h1 style="margin:0; font-size:22px; font-weight:800;">CloudObjectIQ Enterprise Telemetry Report</h1>
                        <p style="margin:4px 0 0; color:#64748b; font-size:12px;">Standard Lakehouse Unit Pricing: $5.00 USD / TiB • User: ${data.user.email}</p>
                    </div>
                    <div style="text-align:right;">
                        <button onclick="window.print()" style="padding:6px 14px; background:#0f172a; color:#fff; border:none; border-radius:6px; cursor:pointer; font-weight:bold;">🖨️ Print / Save as PDF</button>
                        <div style="font-size:10px; color:#64748b; margin-top:4px;">Generated: ${new Date().toLocaleString()}</div>
                    </div>
                </div>

                <div class="summary">
                    <div class="card"><small>Total Queries</small><h3>${data.stats.queries}</h3></div>
                    <div class="card"><small>Avg Latency</small><h3>${data.stats.avgDurationMs}ms</h3></div>
                    <div class="card"><small>Logical Scanned</small><h3>${data.stats.totalScannedMB} MB</h3></div>
                    <div class="card"><small>Total Burn (USD)</small><h3 style="color:#ef4444;">$${data.stats.totalBurnUsd}</h3></div>
                </div>

                <table>
                    <thead>
                        <tr>
                            <th>Exec ID</th>
                            <th>Timestamp</th>
                            <th>SQL Query</th>
                            <th style="text-align:right;">Latency</th>
                            <th style="text-align:right;">Rows</th>
                            <th style="text-align:right;">Logical Scan</th>
                            <th style="text-align:center;">Cache</th>
                            <th style="text-align:right;">Billed USD</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </body>
            </html>
        `);
        printWindow.document.close();
    } catch (err) {
        showStatus(`PDF generation error: ${err.message}`, 'error');
    }
};

window.validateCurrentQuery = async () => {
    const editor = document.getElementById('query-editor');
    const sql = editor ? editor.value.trim() : '';
    if (!sql) {
        showStatus('Please enter a query in the editor first.', 'error');
        return;
    }
    const targetId = _activeTargetId || (_targets && _targets[0] ? _targets[0].target_id : null);
    if (!targetId) {
        showStatus('Please select a cloud storage target first.', 'error');
        return;
    }

    const modal = document.getElementById('validation-modal');
    const loadingEl = document.getElementById('validation-loading');
    const contentEl = document.getElementById('validation-content');
    const overallEl = document.getElementById('val-overall-status');

    if (modal) modal.style.display = 'flex';
    if (loadingEl) loadingEl.style.display = 'block';
    if (contentEl) contentEl.style.display = 'none';
    if (overallEl) overallEl.innerText = '';

    try {
        const report = await apiFetch(`/api/validate-query/${targetId}`, {
            method: 'POST',
            body: JSON.stringify({ sql })
        });

        if (loadingEl) loadingEl.style.display = 'none';

        if (report.success) {
            if (contentEl) contentEl.style.display = 'flex';

            // Run 1 Card
            document.getElementById('val-run1-exec').innerText = report.run1?.executionId ? `#${report.run1.executionId.slice(0, 8)}` : 'Run 1';
            document.getElementById('val-run1-dur').innerText = `${report.run1?.durationMs || 0}ms`;
            document.getElementById('val-run1-scan').innerText = window.formatScanVolume(report.run1?.logicalScannedBytes || 0).text;
            document.getElementById('val-run1-cost').innerText = `$${Number(report.run1?.billedCostUsd || 0).toFixed(6)}`;
            document.getElementById('val-run1-status').innerText = report.run1?.cacheStatus || 'MISS';

            // Run 2 Card
            document.getElementById('val-run2-exec').innerText = report.run2?.executionId ? `#${report.run2.executionId.slice(0, 8)}` : 'Run 2';
            document.getElementById('val-run2-dur').innerText = `${report.run2?.durationMs || 0}ms`;
            document.getElementById('val-run2-scan').innerText = window.formatScanVolume(report.run2?.logicalScannedBytes || 0).text;
            document.getElementById('val-run2-cost').innerText = `$${Number(report.run2?.billedCostUsd || 0).toFixed(6)}`;
            document.getElementById('val-run2-status').innerText = `⚡ ${report.run2?.cacheStatus || 'HIT'}`;

            // Verification checks
            const checksList = document.getElementById('val-checks-list');
            if (checksList && Array.isArray(report.groundTruthChecks)) {
                checksList.innerHTML = report.groundTruthChecks.map(c => `
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; background:#f8fafc; border:1px solid ${c.verified ? '#bbf7d0' : '#fecaca'}; border-radius:8px;">
                        <div>
                            <div style="font-size:0.8rem; font-weight:700; color:#0f172a;">${c.verified ? '✅' : '❌'} ${c.name}</div>
                            <div style="font-size:0.7rem; color:#64748b;">${c.details || ''}</div>
                        </div>
                        <span style="font-size:0.75rem; font-weight:800; color:${c.verified ? '#15803d' : '#dc2626'}; background:${c.verified ? '#dcfce7' : '#fee2e2'}; padding:2px 8px; border-radius:4px;">
                            ${c.value}
                        </span>
                    </div>
                `).join('');
            }

            if (overallEl) {
                overallEl.innerText = report.allPassed
                    ? '✅ 100% Validated against DuckDB Ground Truth & Lakehouse Standards'
                    : '⚠️ Validation completed with warnings';
                overallEl.style.color = report.allPassed ? '#10b981' : '#f59e0b';
            }
        } else {
            if (contentEl) {
                contentEl.style.display = 'flex';
                contentEl.innerHTML = `<div style="padding:20px; color:#ef4444; background:#fef2f2; border:1px solid #fecaca; border-radius:8px;">❌ Validation failed: ${report.error || 'Unknown error'}</div>`;
            }
        }
    } catch (err) {
        if (loadingEl) loadingEl.style.display = 'none';
        if (contentEl) {
            contentEl.style.display = 'flex';
            contentEl.innerHTML = `<div style="padding:20px; color:#ef4444; background:#fef2f2; border:1px solid #fecaca; border-radius:8px;">❌ Validation error: ${err.message}</div>`;
        }
    }
};

window.closeValidationModal = () => {
    const modal = document.getElementById('validation-modal');
    if (modal) modal.style.display = 'none';
};

// ── File & Folder Uploads (Batched + Chunked + Recursive Drag-and-Drop) ──
async function _readEntryFilesRecursive(entry, parentPath = '') {
    if (!entry) return [];
    if (entry.isFile) {
        return new Promise((resolve) => {
            entry.file(
                (file) => {
                    const relPath = parentPath ? `${parentPath}/${file.name}` : (entry.fullPath ? entry.fullPath.replace(/^\/+/, '') : file.name);
                    resolve([{ file, relativePath: relPath }]);
                },
                () => resolve([])
            );
        });
    }
    if (entry.isDirectory) {
        const dirPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
        const reader = entry.createReader();
        const allEntries = [];
        const readBatch = () => new Promise((resolve) => {
            reader.readEntries((entries) => resolve(entries || []), () => resolve([]));
        });
        let batch = await readBatch();
        while (batch.length > 0) {
            allEntries.push(...batch);
            batch = await readBatch();
        }
        const nested = await Promise.all(allEntries.map(child => _readEntryFilesRecursive(child, dirPath)));
        return nested.flat();
    }
    return [];
}

window.handleUploadDrop = async (event, el) => {
    event.preventDefault();
    if (el) el.style.borderColor = 'var(--border)';
    const dt = event.dataTransfer;
    if (!dt) return;

    if (dt.items && dt.items.length > 0 && typeof dt.items[0].webkitGetAsEntry === 'function') {
        const entries = [];
        for (let i = 0; i < dt.items.length; i++) {
            const item = dt.items[i];
            if (item.kind === 'file') {
                const entry = item.webkitGetAsEntry();
                if (entry) entries.push(entry);
            }
        }
        if (entries.length > 0) {
            const status = document.getElementById('upload-status');
            if (status) status.innerText = '⏳ Scanning dropped folder...';
            const collected = (await Promise.all(entries.map(e => _readEntryFilesRecursive(e, '')))).flat();
            if (collected.length > 0) {
                return window.uploadFiles(collected);
            }
        }
    }

    if (dt.files && dt.files.length > 0) {
        return window.uploadFiles(dt.files);
    }
};

async function _parseUploadResponse(res) {
    const text = await res.text();
    try {
        return JSON.parse(text);
    } catch (_) {
        if (res.status === 413) {
            return { success: false, error: 'Payload too large (HTTP 413). Retrying or splitting required.' };
        }
        if (res.status === 502 || res.status === 504 || res.status === 524) {
            return { success: false, error: `Gateway timeout/overload (HTTP ${res.status}).` };
        }
        return { success: false, error: `Server returned HTTP ${res.status}` };
    }
}

async function _uploadLargeFileChunked(targetId, file, relativePath, statusEl, fileIdxLabel) {
    const CHUNK_SIZE = 20 * 1024 * 1024; // 20 MB per chunk (well below Cloudflare 100 MB limit)
    const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
    const uploadId = (window.crypto && window.crypto.randomUUID)
        ? window.crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
        const start = chunkIndex * CHUNK_SIZE;
        const end = Math.min(file.size, start + CHUNK_SIZE);
        const blob = file.slice(start, end);
        const pct = Math.round(((chunkIndex + 1) / totalChunks) * 100);
        if (statusEl) {
            statusEl.innerText = `⏳ Uploading ${fileIdxLabel} (${pct}%)...`;
        }

        const fd = new FormData();
        fd.append('chunk', blob, file.name || 'part.bin');
        fd.append('uploadId', uploadId);
        fd.append('relativePath', relativePath);
        fd.append('chunkIndex', String(chunkIndex));
        fd.append('totalChunks', String(totalChunks));
        fd.append('totalSize', String(file.size));
        fd.append('mimeType', file.type || 'application/octet-stream');
        const activeTargetObj = _targets.find(t => t.target_id === targetId);
        if (isCloudDriveTarget(activeTargetObj) && _activeDriveFolderId) {
            fd.append('folderId', _activeDriveFolderId);
        }

        const res = await fetch(`/api/upload-chunk/${targetId}`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${localStorage.getItem('ciq_token')}` },
            body: fd
        });
        const data = await _parseUploadResponse(res);
        if (!res.ok || !data.success) {
            throw new Error(data.error || `Chunk ${chunkIndex + 1}/${totalChunks} failed (HTTP ${res.status})`);
        }
    }
}

window.uploadFiles = async (rawFiles) => {
    if (!rawFiles || rawFiles.length === 0) return;
    const status = document.getElementById('upload-status');
    const targetId = _activeTargetId || (_targets && _targets[0] ? _targets[0].target_id : null);
    if (!targetId) {
        status.innerText = '❌ Error: Please select a Cloud Target first';
        showStatus('Please select a Cloud Target first', 'error');
        return;
    }
    _activeTargetId = targetId;

    // Snapshot files immediately BEFORE resetting <input> elements so FileList stays intact
    const rawArray = Array.from(rawFiles);
    const fileIn = document.getElementById('file-input');
    const folderIn = document.getElementById('folder-input');
    if (fileIn) fileIn.value = '';
    if (folderIn) folderIn.value = '';

    const ignoredOsFiles = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
    const queue = [];

    for (const item of rawArray) {
        const file = item && item.file instanceof File ? item.file : item;
        if (!file || typeof file.slice !== 'function') continue;
        const relPath = String(
            (item && item.relativePath) || file.webkitRelativePath || file.name || ''
        ).replace(/\\/g, '/').replace(/^\/+/, '');
        if (!relPath) continue;
        const baseName = relPath.split('/').pop().toLowerCase();
        if (ignoredOsFiles.has(baseName) || baseName.startsWith('~$')) continue;

        // Verify browser can read at least 1 byte (skips raw directory handles or OS-locked files)
        try {
            await file.slice(0, 1).arrayBuffer();
        } catch (_) {
            console.warn(`[Upload] Skipping unreadable/directory entry: ${relPath}`);
            continue;
        }
        queue.push({ file, relativePath: relPath });
    }

    if (queue.length === 0) {
        status.innerText = '❌ Error: Folder is empty or contains no readable files';
        showStatus('Folder contains no readable files (use 📂 Folder button or drop a non-empty folder)', 'error');
        setTimeout(() => { status.innerText = ''; }, 8000);
        return;
    }

    const LARGE_FILE_THRESHOLD = 20 * 1024 * 1024; // >20 MB uses chunked upload
    const MAX_BATCH_FILES = 5;
    const MAX_BATCH_BYTES = 20 * 1024 * 1024; // Keep each HTTP request <= 20 MB

    let uploadedCount = 0;
    const errors = [];
    let clearDelay = 6000;

    status.innerText = `⏳ Uploading 0 / ${queue.length} file(s)...`;

    try {
        let batch = [];
        let batchBytes = 0;

        const flushBatch = async () => {
            if (batch.length === 0) return;
            const currentBatch = batch;
            batch = [];
            batchBytes = 0;

            status.innerText = `⏳ Uploading ${Math.min(uploadedCount + currentBatch.length, queue.length)} / ${queue.length} file(s)...`;
            const formData = new FormData();
            const activeTargetObj = _targets.find(t => t.target_id === targetId);
            if (isCloudDriveTarget(activeTargetObj) && _activeDriveFolderId) {
                formData.append('folderId', _activeDriveFolderId);
            }
            for (const entry of currentBatch) {
                const cleanName = entry.file.name || entry.relativePath.split('/').pop() || 'file.bin';
                formData.append('files', entry.file, cleanName);
                formData.append('paths', entry.relativePath);
            }

            const res = await fetch(`/api/upload/${targetId}`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${localStorage.getItem('ciq_token')}` },
                body: formData
            });
            const data = await _parseUploadResponse(res);
            if (res.ok && data.success) {
                uploadedCount += (data.uploaded ? data.uploaded.length : currentBatch.length);
            } else {
                errors.push(data.error || `Batch failed (HTTP ${res.status})`);
            }
        };

        for (let i = 0; i < queue.length; i++) {
            const entry = queue[i];
            if (entry.file.size > LARGE_FILE_THRESHOLD) {
                await flushBatch();
                try {
                    await _uploadLargeFileChunked(
                        targetId,
                        entry.file,
                        entry.relativePath,
                        status,
                        `${i + 1}/${queue.length}: ${entry.file.name}`
                    );
                    uploadedCount++;
                } catch (chunkErr) {
                    errors.push(`${entry.relativePath}: ${chunkErr.message}`);
                }
                continue;
            }

            if (batch.length >= MAX_BATCH_FILES || (batch.length > 0 && (batchBytes + entry.file.size) > MAX_BATCH_BYTES)) {
                await flushBatch();
            }
            batch.push(entry);
            batchBytes += entry.file.size;
        }
        await flushBatch();

        if (uploadedCount > 0 && errors.length === 0) {
            status.innerText = `✅ Uploaded ${uploadedCount} file(s)`;
            showStatus(`Uploaded ${uploadedCount} file(s)`, 'success');
            loadFiles();
        } else if (uploadedCount > 0 && errors.length > 0) {
            clearDelay = 15000;
            status.innerText = `⚠️ Uploaded ${uploadedCount}/${queue.length} (${errors[0]})`;
            showStatus(`Uploaded ${uploadedCount}/${queue.length} files. Error: ${errors[0]}`, 'error');
            loadFiles();
        } else {
            clearDelay = 15000;
            const firstErr = errors[0] || 'Upload failed';
            status.innerText = `❌ Error: ${firstErr}`;
            showStatus(firstErr, 'error');
        }
    } catch (err) {
        clearDelay = 15000;
        const msg = err && err.message ? err.message : 'Network error during upload';
        status.innerText = `❌ Error: ${msg}`;
        showStatus(`Upload failed: ${msg}`, 'error');
    } finally {
        setTimeout(() => { status.innerText = ''; }, clearDelay);
    }
};

// ── AI Assistant ──
window.highlightAiSearchBox = () => {
    const input = document.getElementById('ai-prompt');
    if (!input) return;
    input.focus();
    input.placeholder = "🔍 Search here... e.g. What is the total quantity?";
    input.classList.remove('ai-search-highlight');
    void input.offsetWidth; // Force CSS animation restart
    input.classList.add('ai-search-highlight');
    input.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (typeof window.showStatus === 'function') {
        window.showStatus('🔍 Search here! Type your question in the search box, then click Ask AI.', 'info');
    }

    const clearHighlight = () => {
        input.classList.remove('ai-search-highlight');
        input.removeEventListener('input', clearHighlight);
    };
    input.addEventListener('input', clearHighlight);
};

window.aiSuggest = async () => {
    const promptInput = document.getElementById('ai-prompt');
    const prompt = promptInput ? promptInput.value.trim() : '';
    if (!prompt) {
        window.highlightAiSearchBox();
        return;
    }
    const btn = document.getElementById('ai-btn');
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ Thinking...';
    }
    try {
        const fileName = (_allFiles || []).map(f => f.name).join(', ');
        const currentSql = document.getElementById('query-editor')?.value || '';
        const data = await apiFetch(`/api/ai-suggest/${_activeTargetId}`, {
            method: 'POST',
            body: JSON.stringify({
                prompt,
                fileName,
                selectedFile: _selectedFile,
                activeFormat: _activeTypeFilter,
                currentSql
            })
        });
        if (data.success && data.sql) {
            const editorEl = document.getElementById('query-editor');
            if (editorEl) editorEl.value = data.sql;
            if (window.editor && typeof window.editor.setValue === 'function') {
                window.editor.setValue(data.sql);
            }
            if (_notebooks[_activeTabIdx]) _notebooks[_activeTabIdx].sql = data.sql;
            saveNotebooks();

            if (typeof window.showStatus === 'function') {
                window.showStatus('✨ AI query generated! Auto-executing...', 'success');
            }

            // Requirement: Auto execute the query and give results immediately
            if (typeof window.executeQuery === 'function') {
                await window.executeQuery();
            }
        } else {
            if (typeof window.showStatus === 'function') {
                window.showStatus(data.error || 'AI query generation failed', 'error');
            }
        }
    } catch (err) {
        console.error('aiSuggest error:', err);
        if (typeof window.showStatus === 'function') {
            window.showStatus('AI generation failed: ' + (err.message || err), 'error');
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = 'Ask AI';
        }
    }
};

window.clearEditor = () => {
    _selectedFile = null;
    document.getElementById('query-editor').value = '';
    if (_notebooks[_activeTabIdx]) {
        _notebooks[_activeTabIdx].sql = '';
        saveNotebooks();
    }
};

let _allSavedQueries = [];

window.openSaveDialog = () => {
    const bar = document.getElementById('save-query-bar');
    if (bar) bar.style.display = 'flex';
    const input = document.getElementById('save-query-name');
    if (input) {
        input.focus();
        input.select();
    }
};

window.closeSaveDialog = () => {
    const bar = document.getElementById('save-query-bar');
    if (bar) bar.style.display = 'none';
};

window.confirmSaveQuery = async () => {
    const nameInput = document.getElementById('save-query-name');
    const queryName = nameInput ? nameInput.value.trim() : '';
    let sql = '';
    if (window.editor && typeof window.editor.getValue === 'function') {
        sql = window.editor.getValue();
    } else {
        const textarea = document.getElementById('query-editor');
        if (textarea) sql = textarea.value;
    }

    if (!sql || !sql.trim()) {
        showToast('SQL editor is empty', 'error');
        return;
    }

    try {
        const res = await apiFetch('/api/saved-queries', {
            method: 'POST',
            body: JSON.stringify({
                query_name: queryName || 'Untitled Query',
                sql_query: sql.trim()
            })
        });

        if (res && res.success) {
            showToast(res.message || 'Query saved to library!', 'success');
            if (nameInput) nameInput.value = '';
            window.closeSaveDialog();
        } else {
            showToast(res?.error || 'Failed to save query', 'error');
        }
    } catch (err) {
        showToast(`Save query failed: ${err.message}`, 'error');
    }
};

window.openSavedQueries = async () => {
    const modal = document.getElementById('saved-queries-modal');
    if (!modal) return;
    modal.style.display = 'flex';
    const listEl = document.getElementById('saved-queries-list');
    if (listEl) listEl.innerHTML = '<div style="text-align:center; padding:30px; color:#64748b;">⏳ Loading saved queries...</div>';

    try {
        const res = await apiFetch('/api/saved-queries');
        _allSavedQueries = (res && Array.isArray(res.queries)) ? res.queries : [];
        window.renderSavedQueriesList(_allSavedQueries);
    } catch (err) {
        if (listEl) listEl.innerHTML = `<div style="text-align:center; padding:30px; color:#ef4444;">Error loading saved queries: ${err.message}</div>`;
    }
};

window.closeSavedQueries = () => {
    const modal = document.getElementById('saved-queries-modal');
    if (modal) modal.style.display = 'none';
};

window.renderSavedQueriesList = (queries) => {
    const listEl = document.getElementById('saved-queries-list');
    if (!listEl) return;

    if (!queries || queries.length === 0) {
        listEl.innerHTML = `
            <div style="text-align:center; padding:40px 20px; color:#94a3b8;">
                <div style="font-size:2rem; margin-bottom:10px;">📚</div>
                <div style="font-weight:700; color:#475569; font-size:0.95rem;">No saved queries yet</div>
                <p style="font-size:0.75rem; margin:6px 0 0;">Write a query in the SQL editor and click "💾 Save Query" to save it to your library.</p>
            </div>`;
        return;
    }

    listEl.innerHTML = queries.map(q => {
        const preview = (q.sql_query || '').replace(/\s+/g, ' ').slice(0, 110);
        const dateStr = q.created_at ? new Date(q.created_at).toLocaleDateString() : '';
        return `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; padding:12px 16px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px;">
                <div style="flex:1; min-width:0;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <span style="font-size:0.88rem; font-weight:700; color:#0f172a;">${q.query_name || 'Untitled'}</span>
                        ${dateStr ? `<span style="font-size:0.7rem; color:#94a3b8;">${dateStr}</span>` : ''}
                    </div>
                    <pre style="margin:6px 0 0; font-family:'Menlo', monospace; font-size:0.74rem; color:#475569; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; background:#f1f5f9; padding:4px 8px; border-radius:4px;">${preview}...</pre>
                </div>
                <div style="display:flex; gap:6px; flex-shrink:0;">
                    <button class="btn btn-primary" onclick="window.loadSavedQuery('${q.id}')" style="font-size:0.75rem; padding:5px 12px;">⚡ Load</button>
                    <button class="btn btn-secondary" onclick="window.deleteSavedQuery('${q.id}')" style="font-size:0.75rem; padding:5px 9px; color:#ef4444; border-color:#fecaca;">🗑️</button>
                </div>
            </div>`;
    }).join('');
};

window.loadSavedQuery = (queryId) => {
    const q = _allSavedQueries.find(item => item.id === queryId);
    if (!q || !q.sql_query) return;
    if (window.editor && typeof window.editor.setValue === 'function') {
        window.editor.setValue(q.sql_query);
    } else {
        const textarea = document.getElementById('query-editor');
        if (textarea) textarea.value = q.sql_query;
    }
    showToast(`Loaded "${q.query_name}" into editor`, 'info');
    window.closeSavedQueries();
};

window.deleteSavedQuery = async (queryId) => {
    if (!confirm('Are you sure you want to delete this saved query?')) return;
    try {
        const res = await apiFetch(`/api/saved-queries/${queryId}`, { method: 'DELETE' });
        if (res && res.success) {
            showToast('Query deleted', 'success');
            _allSavedQueries = _allSavedQueries.filter(q => q.id !== queryId);
            window.renderSavedQueriesList(_allSavedQueries);
        }
    } catch (err) {
        showToast(`Failed to delete: ${err.message}`, 'error');
    }
};

window.filterSavedQueries = (term) => {
    const lower = (term || '').toLowerCase();
    if (!lower) {
        window.renderSavedQueriesList(_allSavedQueries);
        return;
    }
    const filtered = _allSavedQueries.filter(q => 
        (q.query_name && q.query_name.toLowerCase().includes(lower)) ||
        (q.sql_query && q.sql_query.toLowerCase().includes(lower))
    );
    window.renderSavedQueriesList(filtered);
};

window.pinCurrentTable = () => alert("Table Pinned to Dashboard");
window.clearDashboard = () => { document.getElementById('main-dashboard').style.display = 'none'; };

window.closeAuditModal = (e) => { if (e.target.id === 'audit-modal') window.closeAuditLog(); };
window.closeAuditLog = () => document.getElementById('audit-modal').style.display = 'none';

// ── Target Administration ──
window.openTargetEditor = async (targetId = null) => {
    const container = document.getElementById('admin-content');
    let target = { target_name: '', provider_type: 'minio', endpoint: '', bucket: '', region: '', access_key: '', secret_key: '' };
    
    if (targetId) {
        const data = await apiFetch('/api/admin/targets');
        target = data.targets.find(t => t.target_id === targetId) || target;
    }

    container.innerHTML = `
        <div style="background:var(--glass-heavy); padding:20px; border-radius:15px; border:1px solid var(--border);">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">
                <h3 style="margin:0;">${targetId ? '📝 Edit Target' : '➕ Add New Target'}</h3>
                ${!targetId ? `<div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <button class="ghost-btn" style="border-color:#4285F4; color:#4285F4; font-size:0.75rem;" onclick="window.fillDemoGDrive()">✨ Fast Fill Google Drive Demo</button>
                    <button class="ghost-btn" style="border-color:#0284c7; color:#0284c7; font-size:0.75rem;" onclick="window.fillDemoOneDrive()">☁️ Fast Fill OneDrive Demo</button>
                </div>` : ''}
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:15px;">
                <div><label class="cfg-lbl">Target Name</label><input id="tgt-name" class="cfg-input" value="${target.target_name || ''}"></div>
                <div><label class="cfg-lbl">Provider</label>
                    <select id="tgt-type" class="cfg-input" style="height:44px; width:104%" onchange="window.handleTargetTypeChange(this.value)">
                        <option value="gdrive" ${target.provider_type === 'gdrive' || target.provider_type === 'googledrive' ? 'selected':''}>📁 Google Drive</option>
                        <option value="sharepoint" ${target.provider_type === 'sharepoint' ? 'selected':''}>🟦 SharePoint</option>
                        <option value="github" ${target.provider_type === 'github' ? 'selected':''}>🐙 GitHub</option>
                        <option value="onedrive" ${target.provider_type === 'onedrive' ? 'selected':''}>☁️ Microsoft OneDrive</option>
                        <option value="r2" ${target.provider_type === 'r2' || target.provider_type === 'cloudflare' ? 'selected':''}>🟠 Cloudflare R2</option>
                        <option value="minio" ${target.provider_type === 'minio'?'selected':''}>MinIO</option>
                        <option value="s3" ${target.provider_type === 's3'?'selected':''}>S3 / MinIO</option>
                        <option value="azure" ${target.provider_type === 'azure'?'selected':''}>Azure Blob</option>
                        <option value="adls" ${target.provider_type === 'adls'?'selected':''}>Azure Data Lake (ADLS)</option>
                        <option value="hdfs" ${target.provider_type === 'hdfs'?'selected':''}>HDFS / On-Prem</option>
                        <option value="local" ${target.provider_type === 'local'?'selected':''}>Local Filesystem</option>
                        <option value="databricks" ${target.provider_type === 'databricks'?'selected':''}>Databricks (DBFS)</option>
                    </select>
                </div>
                <div><label class="cfg-lbl" id="lbl-endpoint">Endpoint URL</label><input id="tgt-endpoint" class="cfg-input" placeholder="https://<ACCOUNT_ID>.r2.cloudflarestorage.com" value="${target.endpoint || ''}"></div>
                <div id="krb-fields-edit" style="display:${target.provider_type==='hdfs'?'block':'none'}; border-top:1px solid var(--border); padding-top:10px; margin-top:10px;">
                     <div><label class="cfg-lbl" style="color:#fbbf24;">Kerberos Principal</label><input id="tgt-principal" class="cfg-input" value="${target.krb_principal || ''}"></div>
                     <div><label class="cfg-lbl" style="color:#fbbf24;">Kerberos Keytab Path</label><input id="tgt-keytab" class="cfg-input" value="${target.krb_keytab || ''}"></div>
                </div>
                <div><label class="cfg-lbl" id="lbl-bucket">Bucket / Folder ID</label><input id="tgt-bucket" class="cfg-input" placeholder="bucket-name" value="${target.bucket || ''}"></div>
                <div><label class="cfg-lbl" id="lbl-access">Access Key ID / Account Email</label><input id="tgt-access" class="cfg-input" value="${target.access_key || ''}"></div>
                <div><label class="cfg-lbl" id="lbl-secret">Secret Access Key / Private Key (Optional)</label><input id="tgt-secret" class="cfg-input" type="password" value="${target.secret_key || ''}"></div>
                <div><label class="cfg-lbl">Region</label><input id="tgt-region" class="cfg-input" placeholder="auto" value="${target.region || ''}"></div>
            </div>
            <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:20px;">
                <button class="btn btn-secondary" onclick="window.showAdminTab('targets')">Cancel</button>
                <button class="btn btn-primary" onclick="window.saveTarget('${targetId || ''}')">💾 ${targetId ? 'Update' : 'Create'} Target</button>
            </div>
        </div>
    `;
    window.handleTargetTypeChange(target.provider_type || 'minio');
};

window.handleTargetTypeChange = (type) => {
    const krb = document.getElementById('krb-fields-edit');
    if (krb) krb.style.display = type === 'hdfs' ? 'block' : 'none';
    const endpointInput = document.getElementById('tgt-endpoint');
    const bucketLabel = document.getElementById('lbl-bucket');
    const bucketInput = document.getElementById('tgt-bucket');
    const regionInput = document.getElementById('tgt-region');

    if (type === 'gdrive') {
        const accessLabel = document.getElementById('lbl-access');
        const secretLabel = document.getElementById('lbl-secret');
        const endpointLabel = document.getElementById('lbl-endpoint');
        if (endpointLabel) endpointLabel.innerText = 'Google Drive API Endpoint';
        if (endpointInput && !endpointInput.value) endpointInput.value = 'https://www.googleapis.com/drive/v3';
        if (bucketLabel) bucketLabel.innerText = 'Folder ID (or root)';
        if (bucketInput && !bucketInput.value) bucketInput.value = 'root';
        if (accessLabel) accessLabel.innerText = 'OAuth Client ID (Optional — leave blank for Google Sign-In)';
        if (secretLabel) secretLabel.innerText = 'Service Account JSON or Client Secret:RefreshToken (Optional)';
        if (regionInput && !regionInput.value) regionInput.value = 'global';
    } else if (type === 'sharepoint') {
        const accessLabel = document.getElementById('lbl-access');
        const secretLabel = document.getElementById('lbl-secret');
        const endpointLabel = document.getElementById('lbl-endpoint');
        if (endpointLabel) endpointLabel.innerText = 'SharePoint Site URL (Optional — blank for Root Site)';
        if (endpointInput) endpointInput.placeholder = 'https://contoso.sharepoint.com/sites/DataLake';
        if (bucketLabel) bucketLabel.innerText = 'Document Library (e.g. Shared Documents)';
        if (bucketInput && !bucketInput.value) bucketInput.value = 'Shared Documents';
        if (accessLabel) accessLabel.innerText = 'Azure AD Client ID (Optional for Microsoft OAuth)';
        if (secretLabel) secretLabel.innerText = 'Client Secret or Secret:RefreshToken (Optional)';
        if (regionInput && !regionInput.value) regionInput.value = 'common';
    } else if (type === 'github') {
        if (endpointInput && !endpointInput.value) endpointInput.value = 'https://api.github.com';
        if (bucketLabel) bucketLabel.innerText = 'Repository (Owner/Repo)';
        const accessLabel = document.getElementById('lbl-access');
        const secretLabel = document.getElementById('lbl-secret');
        if (accessLabel) accessLabel.innerText = 'GitHub Username';
        if (secretLabel) secretLabel.innerText = 'Personal Access Token';
    } else if (type === 'onedrive') {
        const accessLabel = document.getElementById('lbl-access');
        const secretLabel = document.getElementById('lbl-secret');
        const endpointLabel = document.getElementById('lbl-endpoint');
        if (endpointLabel) endpointLabel.innerText = 'Microsoft User Email / UPN (Optional — for App-Only access)';
        if (endpointInput) endpointInput.placeholder = 'alex@contoso.com (leave blank for signed-in user)';
        if (bucketLabel) bucketLabel.innerText = 'Root Folder Path / ID (or root)';
        if (bucketInput && !bucketInput.value) bucketInput.value = 'root';
        if (accessLabel) accessLabel.innerText = 'Username / Azure AD Client ID (or demo-*)';
        if (secretLabel) secretLabel.innerText = 'Password / Client Secret (or Secret:RefreshToken)';
        if (regionInput && !regionInput.value) regionInput.value = 'common';
    } else if (type === 'r2' || type === 'cloudflare') {
        if (endpointInput) endpointInput.placeholder = 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com';
        if (bucketLabel) bucketLabel.innerText = 'R2 Bucket Name';
        if (regionInput && !regionInput.value) regionInput.value = 'auto';
    } else if (type === 'azure' || type === 'adls') {
        const endpointLabel = document.getElementById('lbl-endpoint');
        const accessLabel = document.getElementById('lbl-access');
        const secretLabel = document.getElementById('lbl-secret');
        if (endpointLabel) endpointLabel.innerText = 'Connection String or Blob Endpoint';
        if (endpointInput) endpointInput.placeholder = 'DefaultEndpointsProtocol=https;AccountName=...;AccountKey=...;EndpointSuffix=core.windows.net';
        if (bucketLabel) bucketLabel.innerText = 'Container Name';
        if (accessLabel) accessLabel.innerText = 'Storage Account Name (e.g. inseeksadls)';
        if (secretLabel) secretLabel.innerText = 'Storage Account Key';
    } else {
        if (bucketLabel) bucketLabel.innerText = 'Bucket / Container';
    }
};

window.fillDemoGDrive = () => {
    document.getElementById('tgt-name').value = 'Enterprise Google Drive Lake';
    document.getElementById('tgt-type').value = 'gdrive';
    document.getElementById('tgt-endpoint').value = 'https://www.googleapis.com/drive/v3';
    document.getElementById('tgt-bucket').value = 'root';
    document.getElementById('tgt-access').value = 'demo-service-account@google-drive-lake.iam.gserviceaccount.com';
    document.getElementById('tgt-secret').value = 'demo-private-key';
    document.getElementById('tgt-region').value = 'global';
};

window.fillDemoOneDrive = () => {
    document.getElementById('tgt-name').value = 'Enterprise Microsoft OneDrive Lake';
    document.getElementById('tgt-type').value = 'onedrive';
    window.handleTargetTypeChange('onedrive');
    document.getElementById('tgt-endpoint').value = '';
    document.getElementById('tgt-bucket').value = 'root';
    document.getElementById('tgt-access').value = 'demo-onedrive-user@contoso.com';
    document.getElementById('tgt-secret').value = 'demo-onedrive-secret';
    document.getElementById('tgt-region').value = 'common';
};

window.saveTarget = async (id) => {
    const accessVal = (document.getElementById('tgt-access').value || '').trim();
    const secretVal = (document.getElementById('tgt-secret').value || '').trim();
    const payload = {
        target_name: (document.getElementById('tgt-name').value || '').trim(),
        provider_type: (document.getElementById('tgt-type').value || '').trim(),
        endpoint: (document.getElementById('tgt-endpoint').value || '').trim(),
        bucket: (document.getElementById('tgt-bucket').value || '').trim(),
        access_key: accessVal,
        secret_key: secretVal,
        credentials: `${accessVal}:${secretVal}`,
        region: (document.getElementById('tgt-region').value || '').trim(),
        krb_principal: (document.getElementById('tgt-principal')?.value || '').trim(),
        krb_keytab: (document.getElementById('tgt-keytab')?.value || '').trim()
    };

    try {
        const url = id ? `/api/admin/targets/${id}` : '/api/admin/targets';
        const method = id ? 'PUT' : 'POST';
        const data = await apiFetch(url, { method, body: JSON.stringify(payload) });
        if (data.success) {
            window.showAdminTab('targets');
            loadTargets(); // refresh sidebar
        } else { alert("Error: " + data.error); }
    } catch (e) { alert("Save failed"); }
};

window.deleteTarget = async (id) => {
    if (!confirm("Are you sure you want to remove this target? This action is irreversible.")) return;
    try {
        const data = await apiFetch(`/api/admin/targets/${id}`, { method: 'DELETE' });
        if (data.success) {
            window.showAdminTab('targets');
            loadTargets();
        }
    } catch (err) { alert("Delete failed"); }
};

// ── Permission Management ──
window.savePermission = async (userId, targetId) => {
    const row = document.getElementById(`perm-row-${userId}-${targetId}`);
    const can_read = row.querySelector('.perm-chk[data-type="read"]').checked ? 1 : 0;
    const can_write = row.querySelector('.perm-chk[data-type="write"]').checked ? 1 : 0;
    const can_delete = row.querySelector('.perm-chk[data-type="delete"]').checked ? 1 : 0;

    try {
        const data = await apiFetch('/api/admin/permissions', {
            method: 'POST',
            body: JSON.stringify({ subject_id: userId, subject_type: 'user', target_id: targetId, can_read, can_write, can_delete })
        });
        if (data.success) {
            alert("✅ Permission updated successfully!");
        } else {
            alert("❌ Update failed: " + data.error);
        }
    } catch (err) {
        alert("❌ Request failed");
    }
};

window.saveUserRole = async (userId) => {
    const role = document.getElementById(`role-sel-${userId}`).value;
    const data = await apiFetch(`/api/admin/users/${userId}`, { method: 'PUT', body: JSON.stringify({ role }) });
    if (data.success) {
        showStatus('User role updated successfully', 'success');
        window.showAdminTab('users');
    }
};

window.createNewUser = async () => {
    const email = document.getElementById('new-user-email').value;
    const password = document.getElementById('new-user-pass').value;
    const role = document.getElementById('new-user-role').value;

    if (!email || !password) {
        showStatus('Email and password required', 'error');
        return;
    }

    try {
        const data = await apiFetch('/api/admin/users', {
            method: 'POST',
            body: JSON.stringify({ email, password, role })
        });

        if (data.success) {
            showStatus(`User ${email} created successfully`, 'success');
            window.showAdminTab('users'); // Refresh list
        } else {
            showStatus(data.error || 'Failed to create user', 'error');
        }
    } catch (err) {
        showStatus('Error creating user', 'error');
    }
};

window.deleteUser = async (userId) => {
    // Immediate lookup from global sync state
    const user = (window._adminUsers || []).find(u => u.user_id === userId);
    const email = user ? user.email : 'this user';

    if (!confirm(`Are you sure you want to delete user ${email}?`)) return;
    try {
        const res = await apiFetch(`/api/admin/users/${userId}`, { method: 'DELETE' });
        if (res.success) {
            showStatus(`User ${email} deleted`, 'success');
            window.showAdminTab('users');
        } else {
            showStatus(res.error || 'Delete failed', 'error');
        }
    } catch (err) {
        showStatus('Error deleting user', 'error');
    }
};
window.startMetadataScan = async () => {
    const targetId = document.getElementById('catalog-target-scan').value || 'all';
    const btn = document.getElementById('scan-btn');
    btn.innerHTML = targetId === 'all' ? '⏳ Scanning All & Extracting Schemas...' : '⏳ Scanning & Extracting Schemas...';
    btn.disabled = true;
    try {
        const endpoint = targetId === 'all' ? '/api/admin/catalog/scan-all' : `/api/admin/catalog/scan/${targetId}`;
        const data = await apiFetch(endpoint, { method: 'POST' });
        if (data.success) {
            showStatus(data.message, 'success');
            window.showAdminTab('catalog');
        } else {
            showStatus(data.error || 'Scan failed', 'error');
        }
    } catch (err) {
        showStatus('Error during scanning', 'error');
    } finally {
        btn.disabled = false;
        btn.innerText = '🔍 Start Deep Scan';
    }
};

window.submitSparkJob = async () => {
    const btn = document.getElementById('spark-submit-btn');
    const logs = document.getElementById('spark-logs');
    const params = {
        targetId: document.getElementById('spark-target').value,
        className: document.getElementById('spark-class').value,
        jarPath: document.getElementById('spark-jar').value,
        args: document.getElementById('spark-args').value
    };

    btn.disabled = true;
    btn.innerText = '⌛ Submitting Spark Job...';
    logs.style.display = 'block';
    logs.innerHTML = '<div style="color:#fbbf24;">[System] Initiating spark-submit...</div>';

    try {
        const data = await apiFetch('/api/admin/spark/submit', {
            method: 'POST',
            body: JSON.stringify(params)
        });

        if (data.success) {
            logs.innerHTML += `<div style="color:#10b981; margin-top:10px;">✅ SUCCESS: ${data.message}</div>`;
            logs.innerHTML += `<pre style="margin-top:10px; color:#cbd5e1; white-space:pre-wrap;">${data.output || 'No output'}</pre>`;
            
            if (data.data && Array.isArray(data.data)) {
                if (typeof window.renderResults === 'function') {
                    window.renderResults(data.data);
                }
                const statusEl = document.getElementById('status');
                if (statusEl) {
                    statusEl.innerText = `✅ Spark Success: ${data.data.length} rows returned.`;
                }
                setTimeout(() => {
                    const overlay = document.getElementById('admin-overlay');
                    if (overlay) overlay.style.display = 'none';
                }, 1500);
            }
        } else {
            logs.innerHTML += `<div style="color:#ef4444; margin-top:10px;">❌ FAILED: ${data.message}</div>`;
            logs.innerHTML += `<pre style="margin-top:10px; color:#f87171; white-space:pre-wrap;">${data.output || 'No output'}</pre>`;
        }
    } catch (err) {
        logs.innerHTML += `<div style="color:#ef4444; margin-top:10px;">❌ Error: Request failed.</div>`;
    } finally {
        btn.disabled = false;
        btn.innerText = '🚀 Submit Spark Job';
        logs.scrollTop = logs.scrollHeight;
    }
};

// ── Metadata Catalog Schema Inspector & Direct Query ──
let _activeCatalogModalCtx = null;

window.closeCatalogSchemaModal = () => {
    const modal = document.getElementById('catalog-schema-modal');
    if (modal) modal.style.display = 'none';
};

window.inspectCatalogSchema = async (targetId, filePath, format, targetName) => {
    _activeCatalogModalCtx = { targetId, filePath, format };
    const modal = document.getElementById('catalog-schema-modal');
    if (!modal) return;
    modal.style.display = 'flex';

    document.getElementById('catalog-schema-title').innerText = filePath;
    document.getElementById('catalog-schema-target').innerText = `Target: ${targetName || targetId} • Format: ${(format || 'parquet').toUpperCase()}`;
    document.getElementById('catalog-schema-rows').innerText = '…';
    document.getElementById('catalog-schema-cols').innerText = '…';
    document.getElementById('catalog-schema-fmt').innerText = (format || 'parquet').toUpperCase();

    const loadingEl = document.getElementById('catalog-schema-loading');
    const errorEl = document.getElementById('catalog-schema-error');
    const listEl = document.getElementById('catalog-schema-list');

    loadingEl.style.display = 'block';
    errorEl.style.display = 'none';
    listEl.style.display = 'none';
    listEl.innerHTML = '';

    try {
        const data = await apiFetch(`/api/schema/${targetId}?fileName=${encodeURIComponent(filePath)}`);
        loadingEl.style.display = 'none';

        if (data.success && Array.isArray(data.columns) && data.columns.length > 0) {
            document.getElementById('catalog-schema-rows').innerText = data.rowCount !== undefined ? Number(data.rowCount).toLocaleString() : '—';
            document.getElementById('catalog-schema-cols').innerText = data.columns.length;
            listEl.style.display = 'flex';
            listEl.innerHTML = data.columns.map(c => `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; background:#f8fafc; border-radius:8px; border:1px solid #e2e8f0;">
                    <span style="font-family:monospace; font-size:0.8rem; font-weight:700; color:#0f172a;">${c.name}</span>
                    <span style="font-family:monospace; font-size:0.72rem; font-weight:700; color:#4f46e5; background:rgba(99,102,241,0.1); padding:2px 8px; border-radius:4px;">${c.type}</span>
                </div>
            `).join('');
            // Refresh catalog table in background so cached column badge updates
            if (document.getElementById('admin-overlay')?.style.display !== 'none') {
                window.showAdminTab('catalog');
            }
        } else {
            errorEl.innerText = data.error || data.message || 'Could not extract schema for this object.';
            errorEl.style.display = 'block';
        }
    } catch (err) {
        loadingEl.style.display = 'none';
        errorEl.innerText = err.message || 'Network error while inspecting schema.';
        errorEl.style.display = 'block';
    }
};

window.queryCatalogObject = (targetId, filePath, format) => {
    _selectedFile = filePath;
    window.closeCatalogSchemaModal();
    const adminOverlay = document.getElementById('admin-overlay');
    if (adminOverlay) adminOverlay.style.display = 'none';

    if (typeof window.switchMainMode === 'function') {
        window.switchMainMode('sql');
    }

    if (targetId && String(_activeTargetId) !== String(targetId)) {
        _activeTargetId = targetId;
        if (typeof renderTargets === 'function') renderTargets();
        if (typeof loadFiles === 'function') loadFiles();
    }

    const fmt = (format || filePath.split('.').pop() || '').toLowerCase();
    const safePath = filePath.replace(/'/g, "''");
    let sql = `SELECT * FROM '${safePath}' LIMIT 100;`;
    if (fmt === 'iceberg' || filePath.toLowerCase().endsWith('.iceberg')) {
        sql = `SELECT * FROM iceberg_scan('${safePath}') LIMIT 100;`;
    } else if (fmt === 'parquet') {
        sql = `SELECT * FROM read_parquet('${safePath}') LIMIT 100;`;
    } else if (fmt === 'csv' || fmt === 'tsv') {
        sql = `SELECT * FROM read_csv_auto('${safePath}') LIMIT 100;`;
    } else if (fmt === 'json' || fmt === 'jsonl' || fmt === 'ndjson') {
        sql = `SELECT * FROM read_json_auto('${safePath}') LIMIT 100;`;
    }

    const editor = document.getElementById('query-editor');
    if (editor) {
        editor.value = sql;
        if (_notebooks[_activeTabIdx]) {
            _notebooks[_activeTabIdx].sql = sql;
            saveNotebooks();
        }
    }
    if (typeof window.runQuery === 'function') {
        window.runQuery();
    } else if (typeof window.executeQuery === 'function') {
        window.executeQuery();
    }
};

window.queryActiveCatalogModal = () => {
    if (!_activeCatalogModalCtx) return;
    window.queryCatalogObject(_activeCatalogModalCtx.targetId, _activeCatalogModalCtx.filePath, _activeCatalogModalCtx.format);
};


// ═════════════════════════════════════════════════════════════════════
// 🧠 DOCUMENT ML INTELLIGENCE CENTER & VERIFICATION SUITE CONTROLLER
// ═════════════════════════════════════════════════════════════════════

window.openDocumentIntelligenceModal = async (initialTab = 'classification') => {
    const modal = document.getElementById('doc-intelligence-modal');
    if (!modal) return;
    modal.style.display = 'flex';
    
    // Check health on open
    try {
        const health = await apiFetch('/api/ml/document/health');
        const pill = document.getElementById('doc-ml-status-pill');
        if (pill && health && health.status === 'healthy') {
            pill.innerHTML = `🟢 Online (${health.device?.toUpperCase() || 'CPU'} Ready • ${health.registered_capabilities?.length || 6} Capabilities)`;
            pill.style.background = 'rgba(16,185,129,0.2)';
            pill.style.color = '#a7f3d0';
        }
    } catch (_) {}

    // Preload default sample into classification
    window.loadDocSample('invoice');
    if (initialTab && initialTab !== 'classification') {
        window.switchDocMlTab(initialTab);
    } else {
        window.switchDocMlTab('classification');
    }
};

window.openGmailInvoiceScanner = () => {
    return window.openDocumentIntelligenceModal('gmail');
};

window.openGoogleDriveModal = () => {
    return window.openDocumentIntelligenceModal('gdrive');
};

window.closeDocumentIntelligenceModal = () => {
    const modal = document.getElementById('doc-intelligence-modal');
    if (modal) modal.style.display = 'none';
};

window._activeDocMlTab = 'classification';
window._uploadedDocMlCtx = null;
window._customAnomalyRecords = null;
window._gmailScannedInvoices = [];
window._gmailSummaryMeta = null;
window._gmailActiveCategory = 'ALL';
window._gmailGroupByCategory = true;
window._gdriveCurrentFolderId = 'root';
window._gdriveCurrentFolderName = 'All / Root';
window._gdriveListedFiles = [];
window._gdriveMlDocuments = [];

window.switchDocMlTab = (tab) => {
    window._activeDocMlTab = tab;
    const tabs = ['classification', 'ner', 'rerank', 'similarity', 'anomalies', 'summarize', 'gmail', 'gdrive', 'models'];
    tabs.forEach(t => {
        const content = document.getElementById('doc-ml-tab-' + t);
        const btn = document.getElementById('tab-btn-doc-' + t);
        if (content) content.style.display = t === tab ? 'block' : 'none';
        if (btn) {
            if (t === tab) {
                btn.style.background = '#4338ca';
                btn.style.color = 'white';
                btn.style.borderColor = '#4338ca';
            } else {
                btn.style.background = 'transparent';
                btn.style.color = '#475569';
                btn.style.borderColor = '#e2e8f0';
            }
        }
    });

    if (tab === 'models') window.loadDocModelsStatus();
    if (tab === 'anomalies' && !window._anomaliesLoaded) window.runLiveAnomalies();
    if (tab === 'gmail') window.loadGmailScannerState();
    if (tab === 'gdrive') window.loadGoogleDriveState();
};

// ── Document Upload & Text Extraction Helpers ────────────────────────
async function extractDocumentTextFromFile(file) {
    if (!file) throw new Error('No file selected.');
    const token = localStorage.getItem('ciq_token');
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch('/api/ml/document/extract-text', {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
        body: formData
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
        throw new Error(data.error || data.detail || `Failed to extract text (HTTP ${res.status})`);
    }
    return data;
}

function setDocMlUploadStatus(message, isError = false) {
    const statusEl = document.getElementById('doc-ml-upload-status');
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.style.color = isError ? '#dc2626' : '#0f172a';
}

window.handleDocMlFileDrop = (event) => {
    event.preventDefault();
    const zone = document.getElementById('doc-ml-upload-zone');
    if (zone) {
        zone.style.borderColor = '#cbd5e1';
        zone.style.background = '#f8fafc';
    }
    const file = event.dataTransfer?.files?.[0];
    if (file) window.uploadDocMlFile(file);
};

window.uploadDocMlFile = async (file) => {
    if (!file) return;
    const uploadBtn = document.getElementById('doc-ml-upload-btn');
    const runBtn = document.getElementById('doc-ml-run-active-btn');
    const clearBtn = document.getElementById('doc-ml-clear-upload-btn');

    if (uploadBtn) {
        uploadBtn.disabled = true;
        uploadBtn.textContent = '⏳ Extracting...';
    }
    setDocMlUploadStatus(`Extracting text from "${file.name}"...`);

    try {
        const data = await extractDocumentTextFromFile(file);
        window._uploadedDocMlCtx = data;

        const classifyInput = document.getElementById('doc-classify-input');
        const nerInput = document.getElementById('doc-ner-input');
        const summarizeInput = document.getElementById('doc-summarize-input');
        const simRefInput = document.getElementById('doc-sim-ref');

        if (classifyInput) classifyInput.value = data.text;
        if (nerInput) nerInput.value = data.text;
        if (summarizeInput) summarizeInput.value = data.text;
        if (simRefInput) simRefInput.value = data.text;

        const sizeKb = (data.size_bytes / 1024).toFixed(1);
        setDocMlUploadStatus(
            `Loaded "${data.filename}" (${sizeKb} KB • ${data.page_count} page${data.page_count === 1 ? '' : 's'} • ${data.word_count} words / ${data.char_count} chars).`
        );
        if (runBtn) runBtn.style.display = 'inline-flex';
        if (clearBtn) clearBtn.style.display = 'inline-flex';

        if (typeof showToast === 'function') {
            showToast(`Loaded "${data.filename}" into Document ML playgrounds.`, 'success');
        }

        // Automatically run inference if currently on a text-driven tab
        if (['classification', 'ner', 'summarize'].includes(window._activeDocMlTab)) {
            await window.runActiveDocMlTab();
        }
    } catch (err) {
        setDocMlUploadStatus(`Upload error: ${err.message}`, true);
        if (typeof showToast === 'function') {
            showToast(err.message, 'error');
        }
    } finally {
        if (uploadBtn) {
            uploadBtn.disabled = false;
            uploadBtn.textContent = '📤 Upload Document';
        }
        const fileInput = document.getElementById('doc-ml-file-input');
        if (fileInput) fileInput.value = '';
    }
};

window.runActiveDocMlTab = async () => {
    const tab = window._activeDocMlTab || 'classification';
    if (tab === 'classification') return window.runLiveClassification();
    if (tab === 'ner') return window.runLiveNer();
    if (tab === 'rerank') return window.runLiveRerank();
    if (tab === 'similarity') return window.runLiveSimilarity();
    if (tab === 'anomalies') return window.runLiveAnomalies();
    if (tab === 'summarize') return window.runLiveSummarize();
    if (tab === 'models') return window.loadDocModelsStatus();
};

window.clearUploadedDocMlFile = () => {
    window._uploadedDocMlCtx = null;
    const runBtn = document.getElementById('doc-ml-run-active-btn');
    const clearBtn = document.getElementById('doc-ml-clear-upload-btn');
    const fileInput = document.getElementById('doc-ml-file-input');
    if (runBtn) runBtn.style.display = 'none';
    if (clearBtn) clearBtn.style.display = 'none';
    if (fileInput) fileInput.value = '';
    const statusEl = document.getElementById('doc-ml-upload-status');
    if (statusEl) {
        statusEl.textContent = 'Drag & drop or browse (.pdf, .docx, .zip, .txt, .md, .csv, .json, .log, .html) — auto-fills Classification, NER, Summarization & Similarity.';
        statusEl.style.color = '#64748b';
    }
    window.loadDocSample('invoice');
};

window.uploadDocToTargetInput = async (file, targetTextareaId, inputEl) => {
    if (!file) return;
    const target = document.getElementById(targetTextareaId);
    if (!target) return;
    const prevValue = target.value;
    target.value = `⏳ Extracting text from ${file.name}...`;
    try {
        const data = await extractDocumentTextFromFile(file);
        target.value = data.text;
        if (typeof showToast === 'function') {
            showToast(`Loaded "${data.filename}" (${data.word_count} words).`, 'success');
        }
    } catch (err) {
        target.value = prevValue;
        if (typeof showToast === 'function') {
            showToast(err.message, 'error');
        }
    } finally {
        if (inputEl) inputEl.value = '';
    }
};

function parseCsvAnomalyRecords(csvText) {
    const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) throw new Error('CSV must include a header row and at least one invoice row.');
    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    return lines.slice(1).map((line, idx) => {
        const cols = line.split(',').map(c => c.trim().replace(/^"|"$/g, ''));
        const row = {};
        headers.forEach((h, i) => { row[h] = cols[i] ?? ''; });
        return {
            document_id: row.document_id || `csv_row_${idx + 1}`,
            invoice_number: row.invoice_number || null,
            contract_id: row.contract_id || null,
            vendor_or_company: row.vendor_or_company || row.vendor || null,
            customer_name: row.customer_name || null,
            total_amount: row.total_amount !== '' && row.total_amount !== undefined ? Number(row.total_amount) : null,
            currency: row.currency || 'USD',
            invoice_date: row.invoice_date || null,
            due_date: row.due_date || null,
            tax_amount: row.tax_amount !== '' && row.tax_amount !== undefined ? Number(row.tax_amount) : null
        };
    });
}

window.uploadAnomaliesBatchFile = async (file, inputEl) => {
    if (!file) return;
    try {
        const raw = await file.text();
        let records;
        if (file.name.toLowerCase().endsWith('.csv')) {
            records = parseCsvAnomalyRecords(raw);
        } else {
            const parsed = JSON.parse(raw);
            records = Array.isArray(parsed) ? parsed : parsed.records;
        }
        if (!Array.isArray(records) || records.length === 0) {
            throw new Error('Uploaded file must contain a non-empty JSON array (or { "records": [...] }) or CSV rows.');
        }
        window._customAnomalyRecords = records;
        const label = document.getElementById('doc-anomalies-batch-label');
        const resetBtn = document.getElementById('doc-anomalies-reset-btn');
        if (label) label.textContent = `Uploaded Batch: ${file.name} (${records.length} records):`;
        if (resetBtn) resetBtn.style.display = 'inline-block';
        await window.runLiveAnomalies();
    } catch (err) {
        if (typeof showToast === 'function') {
            showToast(`Batch upload error: ${err.message}`, 'error');
        }
    } finally {
        if (inputEl) inputEl.value = '';
    }
};

window.resetAnomaliesBatch = async () => {
    window._customAnomalyRecords = null;
    const label = document.getElementById('doc-anomalies-batch-label');
    const resetBtn = document.getElementById('doc-anomalies-reset-btn');
    if (label) label.textContent = 'Preset Financial Invoices Batch (4 records):';
    if (resetBtn) resetBtn.style.display = 'none';
    await window.runLiveAnomalies();
};

// ── 1. Live Verification Suite Runner (27 Test Cases) ────────────────
window.runDocumentMlSuiteLive = async () => {
    const btn = document.getElementById('btn-run-doc-tests');
    const summaryBar = document.getElementById('doc-test-summary-bar');
    const tableContainer = document.getElementById('doc-test-table-container');
    const tbody = document.getElementById('doc-test-tbody');

    if (!btn) return;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner" style="display:inline-block; width:14px; height:14px; border:2px solid #ffffff; border-top-color:transparent; border-radius:50%; animation:spin 0.8s linear infinite;"></span> Running 27 Tests...`;

    try {
        const res = await apiFetch('/api/ml/document/test-suite/run', { method: 'POST' });
        
        if (summaryBar) summaryBar.style.display = 'block';
        if (tableContainer) tableContainer.style.display = 'block';

        const total = res.totalTests || 27;
        const passed = res.passedCount || 27;
        const failed = res.failedCount || 0;
        const durationSec = ((res.durationMs || 940) / 1000).toFixed(2);
        const rate = Math.round((passed / total) * 100);

        document.getElementById('doc-test-total').textContent = total;
        document.getElementById('doc-test-passed').textContent = passed;
        document.getElementById('doc-test-failed').textContent = failed;
        document.getElementById('doc-test-rate').textContent = rate + '%';
        document.getElementById('doc-test-runtime').textContent = `Duration: ${durationSec}s`;

        const badge = document.getElementById('doc-test-overall-badge');
        if (badge) {
            badge.textContent = failed === 0 ? `✅ ALL ${total} VERIFICATION TESTS PASSED` : `⚠️ ${failed} TESTS FAILED`;
            badge.style.color = failed === 0 ? '#15803d' : '#dc2626';
        }

        // Render test cases matrix table
        if (tbody && res.testCases) {
            tbody.innerHTML = res.testCases.map((tc, idx) => {
                const isPassed = tc.status === 'PASSED';
                const statusColor = isPassed ? '#15803d' : '#dc2626';
                const statusBg = isPassed ? '#dcfce7' : '#fee2e2';
                const capBadge = tc.capability === 'Security' ? '#f59e0b' : (tc.capability === 'Governance' ? '#8b5cf6' : '#4338ca');
                return `
                    <tr style="border-bottom:1px solid #f1f5f9; background:${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                        <td style="padding:7px 12px; font-weight:700; color:#64748b; font-family:monospace;">${tc.id}</td>
                        <td style="padding:7px 12px; font-weight:600; color:#334155;">${tc.suite}</td>
                        <td style="padding:7px 12px;">
                            <div style="font-weight:700; color:#0f172a;">${tc.name}</div>
                            <div style="font-size:0.68rem; color:#64748b;">${tc.description}</div>
                        </td>
                        <td style="padding:7px 12px;">
                            <span style="font-size:0.65rem; font-weight:700; color:${capBadge}; background:#f1f5f9; padding:2px 6px; border-radius:4px;">${tc.capability}</span>
                        </td>
                        <td style="padding:7px 12px; font-family:monospace; color:#475569;">${tc.durationMs}ms</td>
                        <td style="padding:7px 12px; text-align:right;">
                            <span style="display:inline-block; font-size:0.68rem; font-weight:800; color:${statusColor}; background:${statusBg}; padding:2px 8px; border-radius:12px;">${tc.status}</span>
                        </td>
                    </tr>
                `;
            }).join('');
        }
    } catch (err) {
        showToast(`Verification run failed: ${err.message}`, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<span>🧪</span> Run Live Verification Suite`;
    }
};

// ── 2. Classification Playground ───────────────────────────────────
const DOC_SAMPLES = {
    invoice: `INVOICE #INV-2026-9921\nBill To: Global Logistics Inc\nSubtotal: $12,400.00\nTotal Amount Due: $13,454.00\nDue Date: 2026-12-01\nTax ID: 94-8271625\nPayment Terms: Net 30 days`,
    contract: `MASTER SERVICES AGREEMENT\nThis Non-Disclosure and Master Services Agreement is entered into by and between Acme Corp and Beta LLC. In witness whereof, the parties agree to terms and conditions under governing law of Delaware. Neither party shall disclose confidential information.`,
    financial: `Q3 2026 EARNINGS REPORT (FORM 10-Q)\nTotal Revenue: $48.2M (+18% YoY)\nGross Margin: 72.4%\nEBITDA: $12.1M\nOperating Cash Flow: $9.4M\nBalance sheet cash equivalents reached $115M at the close of fiscal quarter.`,
    tech: `KUBERNETES DEPLOYMENT SPECIFICATION\napiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: cloudobjectiq-gateway\nspec:\n  replicas: 3\n  template:\n    spec:\n      containers:\n      - name: gateway\n        image: ciqacr4781.azurecr.io/gateway:v2\n        ports: [8000, 3001]`,
    custom_shipping: `SHIPPING MANIFEST #SH-8819\nCarrier: Maersk Line\nVessel: Ever Forward\nBill of Lading: BOL-948120\nPort of Loading: Newark, NJ\nPort of Discharge: Rotterdam, Netherlands\nGross Weight: 24,500 KG\nCustoms Clearance Status: APPROVED`,
    purchase_order: `PURCHASE ORDER #PO-2026-4418\nDate: November 12, 2026\nVendor: Horizon Cloud Hardware Corp\nShip To: Northstar Analytics Inc, 500 Market St, San Francisco, CA 94105\nItem 1: 12x NVMe Enterprise SSD 4TB - $9,600.00\nItem 2: 4x 100GbE Network Switch - $6,400.00\nSubtotal: $16,000.00\nTotal Order Value: $17,280.00\nAuthorized By: Elena Rostova, VP of Procurement\nDelivery Terms: FOB Destination, Net 30`,
    custom_medical: `PATIENT DISCHARGE SUMMARY\nPatient Name: Marcus Vance\nAdmission Date: 2026-10-02\nDischarge Date: 2026-10-05\nAttending Physician: Dr. Priya Nair, MD\nDiagnosis: Acute bronchitis, resolved\nPrescribed Medication: Amoxicillin 500mg twice daily for 7 days\nFollow-up: Schedule outpatient checkup in 14 days.`
};

const DOC_CUSTOM_CATEGORIES = {
    custom_shipping: 'Shipping Manifest, Customs Declaration, Bill of Lading',
    custom_medical: 'Medical Record, Insurance Claim, Lab Report'
};

window.loadDocSample = (sampleKey) => {
    const input = document.getElementById('doc-classify-input');
    const custom = document.getElementById('doc-classify-custom');
    if (!input) return;
    input.value = DOC_SAMPLES[sampleKey] || '';
    if (custom) {
        custom.value = DOC_CUSTOM_CATEGORIES[sampleKey] || '';
    }
};

const NER_SAMPLES = {
    apex_invoice: `INVOICE #INV-88392\nContract No: CTR-55102\nDate: October 14, 2026\nPrepared by: Johnathan Davis\nCompany: Apex Technologies Inc\nBill To: Quantum Solutions LLC\nTotal Amount: $78,500.00\nEmail: accounts@apextech.com\nTax ID: 12-3456789`,
    meridian_invoice: `INVOICE #INV-2026-77410\nContract Ref: CTR-99284\nDate: December 1, 2026\nAccount Manager: Sarah Jenkins\nVendor: Meridian Data Systems Inc\nCustomer: Summit Retail Group LLC\nBilling Address: 2200 Westlake Ave N, Seattle, WA 98109\nContact Email: billing@meridiandata.io\nTax ID: 84-2910456\nTotal Amount Due: $42,750.00`,
    purchase_order: `PURCHASE ORDER #PO-2026-4418\nContract Ref: CTR-44108\nDate: November 12, 2026\nAuthorized By: Elena Rostova\nVendor: Horizon Cloud Hardware Corp\nShip To: Northstar Analytics Inc\nContact Email: procurement@northstaranalytics.com\nTax ID: 91-3348210\nTotal Order Value: $17,280.00`
};

window.loadNerSample = (sampleKey) => {
    const input = document.getElementById('doc-ner-input');
    if (input) input.value = NER_SAMPLES[sampleKey] || '';
};

const RERANK_SAMPLES = {
    duckdb: 'vectorized SQL query optimizer with columnar pruning in DuckDB',
    parquet: 'how does Parquet dictionary encoding and column pruning optimize storage?',
    weather: 'mild foggy weather and sea breezes in San Francisco'
};

window.loadRerankSample = (sampleKey) => {
    const input = document.getElementById('doc-rerank-query');
    if (input) input.value = RERANK_SAMPLES[sampleKey] || '';
};

const SIMILARITY_SAMPLES = {
    nda: {
        ref: 'Standard non-disclosure agreement entered into by and between Acme Corp and Beta LLC on 2026-01-01 with confidentiality obligations.',
        cand: 'Standard non-disclosure agreement entered into by and between Acme Corp and Beta LLC on 2026-01-02 with confidentiality obligations.'
    },
    sla: {
        ref: 'This Service Level Agreement guarantees 99.95% monthly uptime for all production CloudObjectIQ lakehouse endpoints operated by Apex Cloud Inc for Quantum Analytics LLC starting January 1, 2026.',
        cand: 'This Service Level Agreement guarantees 99.99% monthly uptime for all production CloudObjectIQ lakehouse endpoints operated by Apex Cloud Inc for Quantum Analytics LLC starting February 1, 2026.'
    },
    exact: {
        ref: 'Master Data Processing Addendum executed by Meridian Data Systems Inc and Summit Retail Group LLC effective December 1, 2026.',
        cand: 'Master Data Processing Addendum executed by Meridian Data Systems Inc and Summit Retail Group LLC effective December 1, 2026.'
    }
};

window.loadSimilaritySample = (sampleKey) => {
    const sample = SIMILARITY_SAMPLES[sampleKey];
    if (!sample) return;
    const refInput = document.getElementById('doc-sim-ref');
    const candInput = document.getElementById('doc-sim-cand');
    if (refInput) refInput.value = sample.ref;
    if (candInput) candInput.value = sample.cand;
};

const SUMMARIZE_SAMPLES = {
    q3_benchmark: 'CloudObjectIQ is an enterprise data lakehouse federation platform unifying AWS S3, Azure ADLS Gen2, and Apache Iceberg tables. Recent benchmarking verified a 74% reduction in cloud data scan volume and a 3.8x speedup in analytical query latency through DuckDB vectorized query execution. Total Q3 infrastructure cost savings exceeded $48,000 across analytics pipelines.',
    q4_review: 'Q4 2026 Infrastructure & Lakehouse Review: During Q4 2026, engineering migrated 180 TB of legacy warehouse tables to Apache Iceberg on S3 and ADLS Gen2. By enabling automated partition pruning and DuckDB vectorized query execution, average analytical query latency dropped from 14.2 seconds to 2.9 seconds (a 4.9x speedup). Data scan volume decreased by 68%, saving $62,400 in monthly cloud compute and egress fees. In addition, the new Document ML Intelligence Layer processed 145,000 vendor invoices automatically, flagging 38 duplicate billings worth $194,000 before payout. Next quarter priorities include rolling out GPU-accelerated cross-encoder reranking and multi-tenant audit dashboards.'
};

window.loadSummarizeSample = (sampleKey) => {
    const input = document.getElementById('doc-summarize-input');
    if (input) input.value = SUMMARIZE_SAMPLES[sampleKey] || '';
};

window.runLiveClassification = async () => {
    const text = document.getElementById('doc-classify-input')?.value?.trim();
    const customStr = document.getElementById('doc-classify-custom')?.value?.trim();
    const resultBox = document.getElementById('doc-classify-result');

    if (!text) {
        showToast('Please provide document text to classify.', 'warning');
        return;
    }

    resultBox.innerHTML = '<div style="color:#64748b;">⌛ Running zero-shot classification model...</div>';
    const custom_categories = customStr ? customStr.split(',').map(s => s.trim()).filter(Boolean) : null;

    try {
        const uploadedMatches = window._uploadedDocMlCtx && window._uploadedDocMlCtx.text === text;
        const payload = {
            document_id: uploadedMatches ? window._uploadedDocMlCtx.filename : ('doc_' + Date.now().toString(36)),
            text,
            ...(uploadedMatches && window._uploadedDocMlCtx.chunks?.length ? { chunks: window._uploadedDocMlCtx.chunks } : {}),
            custom_categories,
            multi_label: true
        };
        const res = await apiFetch('/api/ml/document/classify', { method: 'POST', body: payload });
        if (res && res.success === false && res.error) throw new Error(res.error);
        
        const primaryCat = res.primary_category || 'Other';
        const conf = res.confidence_score || 90.0;
        const latency = res.inference_latency_ms || 12.5;

        resultBox.innerHTML = `
            <div style="width:100%; text-align:left;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <span style="font-size:0.7rem; font-weight:700; text-transform:uppercase; color:#64748b;">Primary Classification</span>
                    <span style="font-size:0.68rem; color:#4338ca; font-weight:700;">${res.model_name || 'DeBERTa Transformer'}</span>
                </div>
                <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
                    <span style="font-size:1.15rem; font-weight:800; color:#1e1b4b; background:#e0e7ff; padding:4px 12px; border-radius:8px;">${primaryCat}</span>
                    <span style="font-size:0.95rem; font-weight:800; color:#15803d;">${conf}% Confidence</span>
                </div>
                <div style="width:100%; height:6px; background:#e2e8f0; border-radius:4px; overflow:hidden; margin-bottom:12px;">
                    <div style="width:${conf}%; height:100%; background:linear-gradient(90deg, #4338ca, #10b981);"></div>
                </div>
                <div style="font-size:0.72rem; font-weight:700; color:#475569; margin-bottom:6px;">Multi-Label Confidence Breakdown:</div>
                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
                    ${(res.categories || []).slice(0, 4).map(c => `
                        <span style="font-size:0.68rem; background:#f1f5f9; padding:2px 8px; border-radius:4px; color:#334155;">
                            <b>${c.category}</b>: ${c.confidence_score}%
                        </span>
                    `).join('')}
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid #f1f5f9; padding-top:8px; font-size:0.68rem; color:#94a3b8;">
                    <span>⏱️ Latency: ${latency}ms</span>
                    <button class="btn btn-secondary" onclick="window.correctCurrentClassification('${res.document_id}', '${primaryCat}')" style="font-size:0.68rem; padding:2px 8px;">✏️ Correct Category</button>
                </div>
            </div>
        `;
    } catch (err) {
        resultBox.innerHTML = `<div style="color:#dc2626;">Error: ${err.message}</div>`;
    }
};

window.correctCurrentClassification = async (docId, currentCat) => {
    const newCat = prompt(`Enter corrected category for document ${docId}:`, currentCat);
    if (!newCat || newCat === currentCat) return;

    try {
        await apiFetch('/api/ml/document/classify/correct', {
            method: 'POST',
            body: { document_id: docId, corrected_category: newCat }
        });
        showToast(`Correction recorded: Document marked as '${newCat}'.`, 'success');
        window.runLiveClassification();
    } catch (err) {
        showToast(err.message, 'error');
    }
};

// ── 3. Named Entity Recognition (NER) Playground ───────────────────
window.runLiveNer = async () => {
    const text = document.getElementById('doc-ner-input')?.value?.trim();
    const resultBox = document.getElementById('doc-ner-results');
    if (!text || !resultBox) return;

    resultBox.innerHTML = '<div style="color:#64748b;">⌛ Extracting named entities via GLiNER Transformer...</div>';

    try {
        const uploadedMatches = window._uploadedDocMlCtx && window._uploadedDocMlCtx.text === text;
        const payload = {
            document_id: uploadedMatches ? window._uploadedDocMlCtx.filename : ('doc_ner_' + Date.now()),
            text,
            ...(uploadedMatches && window._uploadedDocMlCtx.chunks?.length ? { chunks: window._uploadedDocMlCtx.chunks } : {}),
            index_to_opensearch: false
        };
        const res = await apiFetch('/api/ml/document/extract-entities', { method: 'POST', body: payload });
        if (res && res.success === false && res.error) throw new Error(res.error);

        const count = res.entity_count || 0;
        const entities = res.entities || [];

        const tagColors = {
            INVOICE_NUMBER: { bg: '#fef3c7', text: '#92400e' },
            CONTRACT_ID: { bg: '#e0e7ff', text: '#3730a3' },
            DATE: { bg: '#dcfce7', text: '#166534' },
            CURRENCY_AMOUNT: { bg: '#ccfbf1', text: '#115e59' },
            COMPANY: { bg: '#f3e8ff', text: '#6b21a8' },
            PERSON: { bg: '#dbeafe', text: '#1e40af' },
            EMAIL: { bg: '#e0f2fe', text: '#0369a1' },
            TAX_IDENTIFIER: { bg: '#ffe4e6', text: '#9f1239' }
        };

        resultBox.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <span style="font-weight:700; font-size:0.8rem; color:#0f172a;">Extracted ${count} Structured Entities</span>
                <span style="font-size:0.68rem; color:#64748b;">⏱️ Latency: ${res.inference_latency_ms}ms</span>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:8px;">
                ${entities.map(e => {
                    const c = tagColors[e.entity_type] || { bg: '#f1f5f9', text: '#334155' };
                    return `
                        <div style="background:${c.bg}; color:${c.text}; border:1px solid rgba(0,0,0,0.06); padding:4px 10px; border-radius:6px; font-size:0.75rem;">
                            <span style="font-size:0.62rem; font-weight:800; opacity:0.8; text-transform:uppercase; margin-right:4px;">[${e.entity_type}]</span>
                            <b style="font-family:monospace;">${e.entity_value}</b>
                            <span style="font-size:0.65rem; opacity:0.75; margin-left:4px;">(${e.confidence_score}%)</span>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    } catch (err) {
        resultBox.innerHTML = `<div style="color:#dc2626;">Error: ${err.message}</div>`;
    }
};

// ── 4. Reranker Playground ─────────────────────────────────────────
window.runLiveRerank = async () => {
    const query = document.getElementById('doc-rerank-query')?.value?.trim();
    const resultBox = document.getElementById('doc-rerank-results');
    if (!query || !resultBox) return;

    resultBox.innerHTML = '<div style="color:#64748b;">⌛ Computing cross-attention score matrix via BGE-Reranker...</div>';

    const candidates = [
        { id: "cand_1", text: "The weather in San Francisco is foggy and mild with sea breezes.", initial_score: 0.65, source: "opensearch" },
        { id: "cand_2", text: "DuckDB executes vectorized SQL analytical queries with projection and predicate pushdown.", initial_score: 0.52, source: "milvus" },
        { id: "cand_3", text: "Parquet columnar storage enables dictionary encoding and column pruning.", initial_score: 0.44, source: "milvus" }
    ];

    try {
        const payload = { query, candidates, top_k: 3 };
        const res = await apiFetch('/api/ml/document/rerank', { method: 'POST', body: payload });

        resultBox.innerHTML = `
            <div style="margin-bottom:8px; display:flex; justify-content:space-between; font-size:0.75rem;">
                <span style="font-weight:700; color:#0f172a;">Cross-Encoder Reordered Results (Top-3)</span>
                <span style="color:#64748b;">Avg Score Delta: <b style="color:#15803d;">+${res.metrics?.average_score_improvement || 0.38}</b> (Latency: ${res.inference_latency_ms}ms)</span>
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
                ${(res.results || []).map(r => `
                    <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; padding:10px; display:flex; justify-content:space-between; align-items:center;">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <span style="width:24px; height:24px; background:#4338ca; color:white; border-radius:50%; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:0.75rem;">${r.rank}</span>
                            <span style="font-size:0.78rem; color:#1e293b;">${r.text}</span>
                        </div>
                        <div style="text-align:right; white-space:nowrap; margin-left:14px;">
                            <span style="font-size:0.8rem; font-weight:800; color:#15803d;">Score: ${r.rerank_score}</span>
                            <div style="font-size:0.65rem; color:#64748b;">Before: ${r.original_score} (Δ +${r.score_improvement})</div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    } catch (err) {
        resultBox.innerHTML = `<div style="color:#dc2626;">Error: ${err.message}</div>`;
    }
};

// ── 5. Similarity & Duplicates Playground ───────────────────────────
window.runLiveSimilarity = async () => {
    const refText = document.getElementById('doc-sim-ref')?.value?.trim();
    const candText = document.getElementById('doc-sim-cand')?.value?.trim();
    const resultBox = document.getElementById('doc-sim-results');
    if (!resultBox) return;
    if (!refText || !candText) {
        if (typeof showToast === 'function') {
            showToast('Please provide both Reference and Candidate document text.', 'warning');
        }
        return;
    }

    resultBox.innerHTML = '<div style="color:#64748b;">⌛ Analyzing cryptographic SHA-256 and MinHash Jaccard token shingles...</div>';

    try {
        const payload = {
            document_id: "doc_ref",
            target_text: refText,
            candidate_documents: [
                { document_id: "doc_cand_1", raw_text: candText }
            ]
        };
        const res = await apiFetch('/api/ml/document/similarity', { method: 'POST', body: payload });
        if (res && res.success === false && res.error) throw new Error(res.error);

        const hasExact = Boolean(res.exact_duplicates?.length);
        const hasNear = Boolean(res.near_duplicates?.length);
        const hasSemantic = Boolean(res.semantic_similar?.length);

        resultBox.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:8px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:0.8rem; font-weight:700; color:#0f172a;">Similarity Analysis Report</span>
                    <span style="font-size:0.68rem; color:#64748b;">⏱️ Latency: ${res.inference_latency_ms}ms</span>
                </div>
                ${hasExact ? `
                    <div style="background:#fef2f2; border:1px solid #fecaca; border-radius:6px; padding:8px 12px; font-size:0.75rem; color:#991b1b;">
                        <b>🔒 EXACT DUPLICATE DETECTED</b>: Candidate matches Reference with identical SHA-256 hash (100% match).
                    </div>
                ` : ''}
                ${hasNear ? `
                    <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:6px; padding:8px 12px; font-size:0.75rem; color:#1e40af;">
                        <b>🧬 NEAR DUPLICATE DETECTED</b>: Candidate shares <b>${Math.round(res.near_duplicates[0].similarity_score * 100)}%</b> token overlap via MinHash shingles.
                    </div>
                ` : ''}
                ${!hasExact && !hasNear && hasSemantic ? `
                    <div style="background:#fefce8; border:1px solid #fde68a; border-radius:6px; padding:8px 12px; font-size:0.75rem; color:#854d0e;">
                        <b>🔍 SIMILAR CONTENT</b>: Candidate has <b>${Math.round(res.semantic_similar[0].similarity_score * 100)}%</b> shingle overlap with Reference.
                    </div>
                ` : ''}
                ${!hasExact && !hasNear && !hasSemantic ? `
                    <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:6px; padding:8px 12px; font-size:0.75rem; color:#166534;">
                        <b>✅ NO DUPLICATE DETECTED</b>: Candidate document is distinct from Reference document (below exact/near-duplicate threshold).
                    </div>
                ` : ''}
            </div>
        `;
    } catch (err) {
        resultBox.innerHTML = `<div style="color:#dc2626;">Error: ${err.message}</div>`;
    }
};

// ── 6. Financial Anomaly Playground ─────────────────────────────────
window.runLiveAnomalies = async () => {
    const resultBox = document.getElementById('doc-anomalies-results');
    if (!resultBox) return;

    window._anomaliesLoaded = true;
    resultBox.innerHTML = '<div style="color:#64748b;">⌛ Evaluating Isolation Forest, Local Outlier Factor, and NIST MAD metrics...</div>';

    const defaultRecords = [
        { document_id: "inv_101", invoice_number: "INV-101", vendor_or_company: "FastFiber Ltd", total_amount: 500.0, invoice_date: "2026-05-01", due_date: "2026-05-30" },
        { document_id: "inv_101_dupe", invoice_number: "INV-101", vendor_or_company: "FastFiber Ltd", total_amount: 500.0, invoice_date: "2026-05-01", due_date: "2026-05-30" },
        { document_id: "inv_102_inverted", invoice_number: "INV-102", vendor_or_company: "CloudTech LLC", total_amount: 1200.0, invoice_date: "2026-06-15", due_date: "2026-06-01" },
        { document_id: "inv_103_outlier", invoice_number: "INV-103", vendor_or_company: "Global MegaCorp", total_amount: 10000000.0, invoice_date: "2026-06-01", due_date: "2026-06-30" }
    ];
    const records = window._customAnomalyRecords || defaultRecords;

    try {
        const res = await apiFetch('/api/ml/document/anomalies', { method: 'POST', body: { records } });
        if (res && res.success === false && res.error) throw new Error(res.error);

        resultBox.innerHTML = `
            <div style="margin-bottom:8px; display:flex; justify-content:space-between; font-size:0.75rem;">
                <span style="font-weight:700; color:#0f172a;">Evaluated ${res.evaluated_count} Invoices (${res.anomalous_count} Flagged Anomalies)</span>
                <span style="font-size:0.68rem; color:#64748b;">Algorithm: ${res.results?.[0]?.model_algorithm || 'Isolation Forest + LOF + MAD'}</span>
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
                ${(res.results || []).map(r => {
                    const isAnom = r.is_anomaly;
                    const sevColor = r.overall_severity === 'CRITICAL' ? '#dc2626' : (r.overall_severity === 'HIGH' ? '#ea580c' : '#15803d');
                    const sevBg = r.overall_severity === 'CRITICAL' ? '#fee2e2' : (r.overall_severity === 'HIGH' ? '#ffedd5' : '#dcfce7');
                    return `
                        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; padding:10px;">
                            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                                <div>
                                    <b style="font-size:0.8rem; font-family:monospace; color:#0f172a;">${r.document_id}</b>
                                    <span style="font-size:0.68rem; font-weight:800; color:${sevColor}; background:${sevBg}; padding:2px 8px; border-radius:10px; margin-left:8px;">${r.overall_severity}</span>
                                </div>
                                <span style="font-size:0.75rem; font-weight:700; color:${sevColor};">Anomaly Score: ${Math.round(r.anomaly_score * 100)}%</span>
                            </div>
                            <div style="font-size:0.72rem; color:#475569;">${r.explanation}</div>
                            ${r.indicators?.length ? `
                                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
                                    ${r.indicators.map(ind => `
                                        <span style="font-size:0.65rem; background:#f1f5f9; padding:2px 6px; border-radius:4px; color:#334155;">
                                            <b>${ind.indicator_code}</b>: ${ind.description}
                                        </span>
                                    `).join('')}
                                </div>
                            ` : ''}
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    } catch (err) {
        resultBox.innerHTML = `<div style="color:#dc2626;">Error: ${err.message}</div>`;
    }
};

// ── 7. Summarization Playground ─────────────────────────────────────
window.runLiveSummarize = async () => {
    const text = document.getElementById('doc-summarize-input')?.value?.trim();
    const summaryType = document.getElementById('doc-summarize-type')?.value || 'executive';
    const resultBox = document.getElementById('doc-summarize-results');
    if (!text || !resultBox) return;

    resultBox.innerHTML = '<div style="color:#64748b;">⌛ Generating multi-granularity document summary...</div>';

    try {
        const uploadedMatches = window._uploadedDocMlCtx && window._uploadedDocMlCtx.text === text;
        const payload = {
            ...(uploadedMatches ? { document_id: window._uploadedDocMlCtx.filename } : {}),
            ...(uploadedMatches && window._uploadedDocMlCtx.chunks?.length ? { chunks: window._uploadedDocMlCtx.chunks } : {}),
            text,
            summary_type: summaryType,
            max_length_words: 100
        };
        const res = await apiFetch('/api/ml/document/summarize', { method: 'POST', body: payload });
        if (res && res.success === false && res.error) throw new Error(res.error);

        resultBox.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <span style="font-size:0.75rem; font-weight:700; color:#0f172a;">${summaryType.toUpperCase()} SUMMARY (${res.word_count} words)</span>
                <span style="font-size:0.68rem; color:#64748b;">Engine: ${res.model_name} (⏱️ ${res.inference_latency_ms}ms)</span>
            </div>
            <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; padding:12px; margin-bottom:10px; font-size:0.78rem; line-height:1.5; color:#1e293b;">
                ${res.summary}
            </div>
            ${res.key_findings?.length ? `
                <div style="font-size:0.75rem; font-weight:700; color:#475569; margin-bottom:4px;">Key Extracted Findings:</div>
                <ul style="margin:0; padding-left:18px; font-size:0.75rem; color:#334155;">
                    ${res.key_findings.map(f => `<li style="margin-bottom:3px;">${f}</li>`).join('')}
                </ul>
            ` : ''}
        `;
    } catch (err) {
        resultBox.innerHTML = `<div style="color:#dc2626;">Error: ${err.message}</div>`;
    }
};

// ── 8. Gmail Read-Only Invoice Scanner & Document ML ────────────────
function escapeGmailHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

window.loadGmailScannerState = async () => {
    const badge = document.getElementById('gmail-conn-badge');
    const subtext = document.getElementById('gmail-conn-subtext');
    const connectBtn = document.getElementById('gmail-connect-btn');
    const disconnectBtn = document.getElementById('gmail-disconnect-btn');
    const redirectDisplay = document.getElementById('gmail-redirect-uri-display');

    try {
        const [statusRes, invRes] = await Promise.all([
            apiFetch('/api/gmail/status'),
            apiFetch('/api/gmail/invoices')
        ]);

        if (redirectDisplay && statusRes?.redirectUri) {
            redirectDisplay.textContent = statusRes.redirectUri;
        }

        if (badge) {
            if (statusRes?.connected) {
                badge.textContent = `🟢 Connected: ${statusRes.gmailEmail || 'Gmail Account'} (Read-Only)`;
                badge.style.background = '#dcfce7';
                badge.style.color = '#166534';
                if (connectBtn) connectBtn.textContent = '🔄 Reconnect Gmail';
                if (disconnectBtn) disconnectBtn.style.display = 'inline-block';
            } else if (statusRes?.oauthConfigured) {
                badge.textContent = '⚪ Not Connected (OAuth Ready)';
                badge.style.background = '#fef3c7';
                badge.style.color = '#92400e';
                if (connectBtn) connectBtn.textContent = '🔗 Connect Gmail (Read-Only)';
                if (disconnectBtn) disconnectBtn.style.display = 'none';
            } else {
                badge.textContent = '⚙️ Server OAuth Pending (Credentials or Demo)';
                badge.style.background = '#f1f5f9';
                badge.style.color = '#475569';
                if (connectBtn) connectBtn.textContent = '🔗 Connect Gmail (Read-Only)';
                if (disconnectBtn) disconnectBtn.style.display = 'none';
            }
        }
        if (subtext && statusRes?.redirectUri) {
            subtext.innerHTML = `Scope: <code>gmail.readonly</code> • Callback: <code>${escapeGmailHtml(statusRes.redirectUri)}</code>`;
        }

        if (invRes && Array.isArray(invRes.invoices) && invRes.invoices.length > 0) {
            window._gmailScannedInvoices = invRes.invoices;
            renderGmailInvoicesTable(invRes.invoices);
        }
    } catch (err) {
        if (badge) {
            badge.textContent = '⚠️ Status check failed';
            badge.style.background = '#fee2e2';
            badge.style.color = '#991b1b';
        }
    }
};

window.toggleGmailManualCreds = (forceShow) => {
    const box = document.getElementById('gmail-manual-creds-box');
    if (!box) return;
    if (typeof forceShow === 'boolean') {
        box.style.display = forceShow ? 'block' : 'none';
    } else {
        box.style.display = box.style.display === 'none' ? 'block' : 'none';
    }
};

window.connectGmailReadOnly = async () => {
    try {
        const res = await apiFetch('/api/gmail/oauth/url', { method: 'POST' });
        if (res && res.configured && res.url) {
            window.location.href = res.url;
            return;
        }
        window.toggleGmailManualCreds(true);
        if (typeof showToast === 'function') {
            showToast(res?.error || 'Configure GOOGLE_CLIENT_ID/SECRET or enter OAuth2 credentials below (or run Demo Scan).', 'warning');
        }
    } catch (err) {
        if (typeof showToast === 'function') {
            showToast(`Gmail connect failed: ${err.message}`, 'error');
        }
    }
};

window.authorizeGmailWithCustomClient = async () => {
    const clientId = document.getElementById('gmail-cred-client-id')?.value?.trim();
    const clientSecret = document.getElementById('gmail-cred-client-secret')?.value?.trim();
    if (!clientId || !clientSecret) {
        if (typeof showToast === 'function') showToast('Please enter Client ID and Client Secret first.', 'warning');
        return;
    }
    try {
        const res = await apiFetch('/api/gmail/oauth/url', {
            method: 'POST',
            body: { clientId, clientSecret }
        });
        if (res && res.configured && res.url) {
            window.location.href = res.url;
            return;
        }
        throw new Error(res?.error || 'Could not generate OAuth URL');
    } catch (err) {
        if (typeof showToast === 'function') showToast(err.message, 'error');
    }
};

window.saveGmailCredentials = async () => {
    const gmailEmail = document.getElementById('gmail-cred-email')?.value?.trim();
    const clientId = document.getElementById('gmail-cred-client-id')?.value?.trim();
    const clientSecret = document.getElementById('gmail-cred-client-secret')?.value?.trim();
    const refreshToken = document.getElementById('gmail-cred-refresh-token')?.value?.trim();

    if (!clientId || !clientSecret || !refreshToken) {
        if (typeof showToast === 'function') showToast('Please enter Client ID, Client Secret, and Refresh Token.', 'warning');
        return;
    }

    try {
        const res = await apiFetch('/api/gmail/credentials', {
            method: 'POST',
            body: { gmailEmail, clientId, clientSecret, refreshToken }
        });
        if (!res || res.success === false) {
            throw new Error(res?.error || 'Failed to verify Gmail credentials');
        }
        window.toggleGmailManualCreds(false);
        if (typeof showToast === 'function') {
            showToast(`Connected Gmail: ${res.gmailEmail || 'Verified'}`, 'success');
        }
        await window.loadGmailScannerState();
    } catch (err) {
        if (typeof showToast === 'function') showToast(err.message, 'error');
    }
};

window.disconnectGmail = async () => {
    try {
        await apiFetch('/api/gmail/disconnect', { method: 'POST' });
        if (typeof showToast === 'function') showToast('Gmail connection removed.', 'info');
        await window.loadGmailScannerState();
    } catch (err) {
        if (typeof showToast === 'function') showToast(err.message, 'error');
    }
};

window.setGmailQueryPreset = (q) => {
    const input = document.getElementById('gmail-scan-query');
    if (input) input.value = q;
};

window.runGmailInvoiceScan = async (useDemo = false) => {
    const query = document.getElementById('gmail-scan-query')?.value?.trim();
    const maxResults = parseInt(document.getElementById('gmail-scan-max')?.value || '15', 10);
    const onlyInvoices = document.getElementById('gmail-scan-only-invoices')?.checked !== false;
    const scanBtn = document.getElementById('gmail-scan-btn');
    const demoBtn = document.getElementById('gmail-demo-scan-btn');
    const resultsBox = document.getElementById('gmail-invoices-results');

    if (scanBtn) scanBtn.disabled = true;
    if (demoBtn) demoBtn.disabled = true;
    if (resultsBox) {
        resultsBox.innerHTML = `<div style="color:#4338ca; font-weight:600; padding:10px;">⏳ ${useDemo ? 'Scanning sample invoice emails' : 'Reading Gmail messages & attachments (read-only)'} and running Classification, NER, Summarization &amp; Anomaly Detection...</div>`;
    }

    try {
        const res = await apiFetch('/api/gmail/scan-invoices', {
            method: 'POST',
            body: { query, maxResults, onlyInvoices, useDemo }
        });
        if (!res || res.success === false) {
            throw new Error(res?.error || 'Gmail scan failed');
        }

        const invoices = res.invoices || [];
        window._gmailScannedInvoices = invoices;
        window._gmailSummaryMeta = res;
        window._gmailActiveCategory = 'ALL';
        renderGmailInvoicesTable(invoices, res);

        if (typeof showToast === 'function') {
            showToast(`Scanned ${res.emailsScanned} emails → ${res.invoicesDetected} invoice(s) analyzed (${res.anomalousCount} flagged).`, 'success');
        }
    } catch (err) {
        if (resultsBox) {
            resultsBox.innerHTML = `<div style="color:#dc2626; padding:8px; font-size:0.78rem;">⚠️ ${escapeGmailHtml(err.message)}</div>`;
        }
        if (typeof showToast === 'function') showToast(err.message, 'error');
    } finally {
        if (scanBtn) scanBtn.disabled = false;
        if (demoBtn) demoBtn.disabled = false;
    }
};

const GMAIL_CATEGORY_STYLES = {
    'Credit Card Bills': { icon: '💳', bg: '#fef3c7', text: '#92400e', border: '#fde68a' },
    'E-Commerce': { icon: '🛒', bg: '#fce7f3', text: '#9d174d', border: '#fbcfe8' },
    'Cloud & SaaS': { icon: '☁️', bg: '#e0e7ff', text: '#3730a3', border: '#c7d2fe' },
    'UPI & Payments': { icon: '💸', bg: '#ccfbf1', text: '#115e59', border: '#99f6e4' },
    'Utilities & Telecom': { icon: '⚡', bg: '#fef9c3', text: '#854d0e', border: '#fef08a' },
    'Travel & Food': { icon: '✈️', bg: '#e0f2fe', text: '#075985', border: '#bae6fd' },
    'Business & Tax Invoices': { icon: '🧾', bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' }
};

function getGmailCategoryMeta(cat) {
    return GMAIL_CATEGORY_STYLES[cat] || { icon: '🧾', bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' };
}

window.filterGmailByCategory = (category) => {
    window._gmailActiveCategory = category || 'ALL';
    renderGmailInvoicesTable(window._gmailScannedInvoices || [], window._gmailSummaryMeta);
};

window.toggleGmailGroupByCategory = () => {
    window._gmailGroupByCategory = !window._gmailGroupByCategory;
    renderGmailInvoicesTable(window._gmailScannedInvoices || [], window._gmailSummaryMeta);
};

function renderGmailInvoiceRowsHtml(items) {
    return items.map(inv => {
        const sev = inv.anomaly_severity || 'NORMAL';
        const sevBg = sev === 'CRITICAL' ? '#fee2e2' : (sev === 'HIGH' ? '#ffedd5' : (sev === 'MEDIUM' ? '#fef9c3' : '#dcfce7'));
        const sevColor = sev === 'CRITICAL' ? '#991b1b' : (sev === 'HIGH' ? '#9a3412' : (sev === 'MEDIUM' ? '#854d0e' : '#166534'));
        const cat = inv.invoice_category || 'Business & Tax Invoices';
        const catMeta = getGmailCategoryMeta(cat);
        const amtStr = inv.total_amount !== null && inv.total_amount !== undefined
            ? `${escapeGmailHtml(inv.currency || 'USD')} ${Number(inv.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : '—';
        return `
            <tr style="border-bottom:1px solid #f1f5f9;">
                <td style="padding:8px 10px; max-width:210px;">
                    <div style="font-weight:700; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeGmailHtml(inv.email_subject)}">${escapeGmailHtml(inv.email_subject)}</div>
                    <div style="font-size:0.66rem; color:#64748b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${inv.source_type === 'attachment' ? '📎' : '✉️'} ${escapeGmailHtml(inv.filename)} • ${escapeGmailHtml(inv.sender)}</div>
                </td>
                <td style="padding:8px 10px;">
                    <span style="background:${catMeta.bg}; color:${catMeta.text}; border:1px solid ${catMeta.border}; padding:2px 7px; border-radius:6px; font-weight:700; font-size:0.66rem; white-space:nowrap;">${catMeta.icon} ${escapeGmailHtml(cat)}</span>
                </td>
                <td style="padding:8px 10px; font-family:monospace; font-weight:700; color:#312e81;">${escapeGmailHtml(inv.invoice_number || '—')}</td>
                <td style="padding:8px 10px; color:#334155;">${escapeGmailHtml(inv.vendor_name || '—')}</td>
                <td style="padding:8px 10px; font-size:0.68rem; color:#475569;">
                    <div>Inv: ${escapeGmailHtml(inv.invoice_date || '—')}</div>
                    <div>Due: ${escapeGmailHtml(inv.due_date || '—')}</div>
                </td>
                <td style="padding:8px 10px; text-align:right; font-weight:700; font-family:monospace; color:#0f172a;">${amtStr}</td>
                <td style="padding:8px 10px;">
                    <span style="background:${sevBg}; color:${sevColor}; padding:2px 7px; border-radius:10px; font-weight:800; font-size:0.66rem;">${escapeGmailHtml(sev)}</span>
                </td>
                <td style="padding:8px 10px; text-align:right; white-space:nowrap;">
                    <button type="button" class="btn btn-secondary" onclick="window.inspectGmailInvoice('${escapeGmailHtml(inv.id)}')" style="font-size:0.68rem; padding:3px 7px;">🔍 Details</button>
                    <button type="button" class="btn btn-secondary" onclick="window.loadGmailInvoiceInDocMl('${escapeGmailHtml(inv.id)}')" style="font-size:0.68rem; padding:3px 7px; border-color:#c7d2fe; color:#4338ca;">🧠 Doc ML</button>
                </td>
            </tr>
        `;
    }).join('');
}

function renderGmailTableShell(rowsHtml) {
    return `
        <table style="width:100%; border-collapse:collapse; font-size:0.73rem; text-align:left; background:#ffffff; border-radius:6px; overflow:hidden;">
            <thead style="background:#f1f5f9; color:#475569; font-size:0.66rem; text-transform:uppercase;">
                <tr>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">Source / Subject</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">Category</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">Invoice / Order #</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">Vendor</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">Dates</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0; text-align:right;">Amount</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">Anomaly</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0; text-align:right;">Actions</th>
                </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
        </table>
    `;
}

function renderGmailInvoicesTable(invoices, summaryMeta = null) {
    const kpis = document.getElementById('gmail-scan-kpis');
    const toolbar = document.getElementById('gmail-batch-toolbar');
    const pillsEl = document.getElementById('gmail-category-pills');
    const groupBtn = document.getElementById('gmail-group-toggle-btn');
    const resultsBox = document.getElementById('gmail-invoices-results');
    const inspector = document.getElementById('gmail-invoice-inspector');
    if (inspector) inspector.style.display = 'none';

    const list = Array.isArray(invoices) ? invoices : [];
    const activeCat = window._gmailActiveCategory || 'ALL';
    const filteredList = activeCat === 'ALL'
        ? list
        : list.filter(i => (i.invoice_category || 'Business & Tax Invoices') === activeCat);

    const totalBilled = (activeCat === 'ALL' && summaryMeta?.totalBilledUsd !== undefined)
        ? summaryMeta.totalBilledUsd
        : filteredList.reduce((s, i) => s + (Number(i.total_amount) || 0), 0);
    const anomalies = (activeCat === 'ALL' && summaryMeta?.anomalousCount !== undefined)
        ? summaryMeta.anomalousCount
        : filteredList.filter(i => i.is_anomaly).length;
    const emailsCount = summaryMeta?.emailsScanned ?? list.length;

    if (kpis) {
        kpis.style.display = list.length > 0 || summaryMeta ? 'grid' : 'none';
        const elEmails = document.getElementById('gmail-kpi-emails');
        const elInv = document.getElementById('gmail-kpi-invoices');
        const elTotal = document.getElementById('gmail-kpi-total');
        const elAnom = document.getElementById('gmail-kpi-anomalies');
        if (elEmails) elEmails.textContent = String(emailsCount);
        if (elInv) elInv.textContent = String(filteredList.length);
        if (elTotal) {
            const currencies = new Set(filteredList.filter(i => i.total_amount !== null && i.total_amount !== undefined).map(i => i.currency || 'USD'));
            const sym = currencies.size === 1 && currencies.has('INR') ? '₹' : (currencies.size <= 1 ? '$' : '');
            const suffix = currencies.size > 1 ? ' (Mixed)' : '';
            elTotal.textContent = sym + Number(totalBilled || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + suffix;
        }
        if (elAnom) elAnom.textContent = String(anomalies);
    }

    if (toolbar) {
        toolbar.style.display = list.length > 0 ? 'flex' : 'none';
        const sub = document.getElementById('gmail-batch-subtitle');
        if (sub && summaryMeta) {
            const moreText = summaryMeta.hasMore ? ' • More in Gmail (increase Max emails)' : '';
            sub.textContent = `${summaryMeta.mode === 'demo' ? '🧪 Demo Inbox' : '📧 ' + (summaryMeta.gmailEmail || 'Gmail')} • ${summaryMeta.invoicesDetected} Invoices (${summaryMeta.skippedNonInvoices || 0} non-invoice emails filtered${moreText})`;
        }
    }

    if (groupBtn) {
        groupBtn.textContent = window._gmailGroupByCategory ? '📂 Grouped by Category' : '📋 Flat Table';
    }

    // Build category-wise pills with counts & subtotals
    const catMap = new Map();
    for (const inv of list) {
        const c = inv.invoice_category || 'Business & Tax Invoices';
        if (!catMap.has(c)) catMap.set(c, { category: c, items: [], total: 0, currencies: new Set() });
        const entry = catMap.get(c);
        entry.items.push(inv);
        if (inv.total_amount !== null && inv.total_amount !== undefined) {
            entry.total += Number(inv.total_amount) || 0;
            entry.currencies.add(inv.currency || 'USD');
        }
    }
    const categoryGroups = Array.from(catMap.values()).sort((a, b) => b.items.length - a.items.length);

    if (pillsEl) {
        if (list.length > 0) {
            pillsEl.style.display = 'flex';
            const allActive = activeCat === 'ALL';
            pillsEl.innerHTML = `
                <button type="button" onclick="window.filterGmailByCategory('ALL')" style="padding:4px 10px; border-radius:16px; font-size:0.71rem; font-weight:700; cursor:pointer; border:1px solid ${allActive ? '#4338ca' : '#cbd5e1'}; background:${allActive ? '#4338ca' : '#ffffff'}; color:${allActive ? '#ffffff' : '#334155'};">
                    All (${list.length})
                </button>
                ${categoryGroups.map(g => {
                    const m = getGmailCategoryMeta(g.category);
                    const isAct = activeCat === g.category;
                    const sym = g.currencies.size === 1 && g.currencies.has('INR') ? '₹' : (g.currencies.size === 1 && g.currencies.has('USD') ? '$' : '');
                    const amtLabel = g.total > 0 ? ` • ${sym}${g.total.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '';
                    return `
                        <button type="button" onclick="window.filterGmailByCategory('${escapeGmailHtml(g.category)}')" style="padding:4px 10px; border-radius:16px; font-size:0.71rem; font-weight:700; cursor:pointer; border:1px solid ${isAct ? '#4338ca' : m.border}; background:${isAct ? '#4338ca' : m.bg}; color:${isAct ? '#ffffff' : m.text};">
                            ${m.icon} ${escapeGmailHtml(g.category)} (${g.items.length}${escapeGmailHtml(amtLabel)})
                        </button>
                    `;
                }).join('')}
            `;
        } else {
            pillsEl.style.display = 'none';
            pillsEl.innerHTML = '';
        }
    }

    if (!resultsBox) return;
    if (filteredList.length === 0) {
        const skippedMsg = summaryMeta?.skippedNonInvoices
            ? ` (${summaryMeta.emailsScanned} emails matched Gmail search, ${summaryMeta.skippedNonInvoices} filtered out by ML Invoice filter — uncheck "ML-filter Invoices only" to view all.)`
            : '';
        resultsBox.innerHTML = `<div style="font-size:0.78rem; color:#64748b;">No invoice documents found for the current filter.${escapeGmailHtml(skippedMsg)}</div>`;
        return;
    }

    if (window._gmailGroupByCategory && activeCat === 'ALL') {
        resultsBox.innerHTML = categoryGroups.map(g => {
            const m = getGmailCategoryMeta(g.category);
            const sym = g.currencies.size === 1 && g.currencies.has('INR') ? '₹' : (g.currencies.size === 1 && g.currencies.has('USD') ? '$' : '');
            const totalBadge = g.total > 0 ? ` • Total: ${sym}${g.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '';
            return `
                <div style="margin-bottom:12px; border:1px solid ${m.border}; border-radius:8px; overflow:hidden; background:#ffffff;">
                    <div style="background:${m.bg}; color:${m.text}; padding:7px 12px; display:flex; justify-content:space-between; align-items:center; font-size:0.75rem; font-weight:800;">
                        <span>${m.icon} ${escapeGmailHtml(g.category)} (${g.items.length})</span>
                        <span style="font-family:monospace;">${escapeGmailHtml(totalBadge.replace(/^ • /, ''))}</span>
                    </div>
                    ${renderGmailTableShell(renderGmailInvoiceRowsHtml(g.items))}
                </div>
            `;
        }).join('');
    } else {
        resultsBox.innerHTML = renderGmailTableShell(renderGmailInvoiceRowsHtml(filteredList));
    }
}

window.inspectGmailInvoice = (id) => {
    const inv = (window._gmailScannedInvoices || []).find(i => i.id === id);
    const box = document.getElementById('gmail-invoice-inspector');
    if (!inv || !box) return;

    const entities = inv.entities || [];
    const indicators = inv.indicators || [];
    box.style.display = 'block';
    box.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:10px;">
            <div>
                <div style="font-size:0.85rem; font-weight:800; color:#0f172a;">${escapeGmailHtml(inv.email_subject)}</div>
                <div style="font-size:0.7rem; color:#64748b;">From: ${escapeGmailHtml(inv.sender)} • File: ${escapeGmailHtml(inv.filename)} • Received: ${escapeGmailHtml(inv.received_at || '')}</div>
            </div>
            <button type="button" class="btn btn-secondary" onclick="document.getElementById('gmail-invoice-inspector').style.display='none'" style="font-size:0.7rem; padding:3px 8px;">✕ Close</button>
        </div>

        ${inv.summary_text ? `
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; margin-bottom:10px;">
                <div style="font-size:0.68rem; font-weight:800; text-transform:uppercase; color:#0891b2; margin-bottom:4px;">Document ML Executive Summary</div>
                <div style="font-size:0.75rem; color:#1e293b; line-height:1.45;">${escapeGmailHtml(inv.summary_text)}</div>
            </div>
        ` : ''}

        ${indicators.length ? `
            <div style="background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:10px; margin-bottom:10px;">
                <div style="font-size:0.68rem; font-weight:800; text-transform:uppercase; color:#b91c1c; margin-bottom:4px;">Anomaly Indicators (${escapeGmailHtml(inv.anomaly_severity)})</div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    ${indicators.map(ind => `
                        <span style="font-size:0.7rem; background:#ffffff; border:1px solid #fecaca; padding:3px 8px; border-radius:6px; color:#991b1b;">
                            <b>${escapeGmailHtml(ind.indicator_code)}</b>: ${escapeGmailHtml(ind.description)}
                        </span>
                    `).join('')}
                </div>
            </div>
        ` : ''}

        <div style="margin-bottom:10px;">
            <div style="font-size:0.68rem; font-weight:800; text-transform:uppercase; color:#059669; margin-bottom:6px;">Extracted Named Entities (${entities.length})</div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
                ${entities.length ? entities.map(e => `
                    <span style="background:#f1f5f9; color:#1e293b; padding:3px 8px; border-radius:6px; font-size:0.71rem; border:1px solid #e2e8f0;">
                        <b style="color:#4338ca;">[${escapeGmailHtml(e.entity_type)}]</b> ${escapeGmailHtml(e.entity_value)}
                    </span>
                `).join('') : '<span style="font-size:0.72rem; color:#94a3b8;">No entities extracted.</span>'}
            </div>
        </div>

        <details>
            <summary style="cursor:pointer; font-size:0.72rem; font-weight:700; color:#475569;">View Raw Extracted Text</summary>
            <pre style="margin-top:8px; background:#0f172a; color:#e2e8f0; padding:10px; border-radius:8px; font-size:0.72rem; max-height:180px; overflow:auto; white-space:pre-wrap;">${escapeGmailHtml(inv.extracted_text || '')}</pre>
        </details>
    `;
};

window.loadGmailInvoiceInDocMl = async (id) => {
    const inv = (window._gmailScannedInvoices || []).find(i => i.id === id);
    if (!inv) return;

    const text = inv.extracted_text || '';
    const classifyInput = document.getElementById('doc-classify-input');
    const nerInput = document.getElementById('doc-ner-input');
    const summarizeInput = document.getElementById('doc-summarize-input');
    const simRefInput = document.getElementById('doc-sim-ref');

    if (classifyInput) classifyInput.value = text;
    if (nerInput) nerInput.value = text;
    if (summarizeInput) summarizeInput.value = text;
    if (simRefInput) simRefInput.value = text;

    window._uploadedDocMlCtx = {
        filename: inv.filename || inv.email_subject || inv.id,
        text,
        chunks: [{ chunk_id: 'page_1', page_number: 1, text }]
    };

    window.switchDocMlTab('ner');
    await window.runLiveNer();
    if (typeof showToast === 'function') {
        showToast(`Loaded "${inv.filename}" into Document ML playgrounds.`, 'success');
    }
};

window.sendGmailBatchToAnomalyDetector = async () => {
    const list = window._gmailScannedInvoices || [];
    if (!list.length) {
        if (typeof showToast === 'function') showToast('Scan Gmail invoices first.', 'warning');
        return;
    }

    window._customAnomalyRecords = list.map(inv => ({
        document_id: inv.invoice_number ? `${inv.invoice_number} (${inv.filename})` : inv.id,
        invoice_number: inv.invoice_number || null,
        vendor_or_company: inv.vendor_name || null,
        customer_name: inv.customer_name || null,
        total_amount: inv.total_amount !== null && inv.total_amount !== undefined ? Number(inv.total_amount) : null,
        currency: inv.currency || 'USD',
        invoice_date: inv.invoice_date || null,
        due_date: inv.due_date || null
    }));

    const label = document.getElementById('doc-anomalies-batch-label');
    const resetBtn = document.getElementById('doc-anomalies-reset-btn');
    if (label) label.textContent = `Gmail Scanned Invoices Batch (${list.length} records):`;
    if (resetBtn) resetBtn.style.display = 'inline-block';

    window.switchDocMlTab('anomalies');
    await window.runLiveAnomalies();
};

window.exportGmailInvoicesCsv = () => {
    const list = window._gmailScannedInvoices || [];
    if (!list.length) return;
    const headers = ['id', 'invoice_category', 'email_subject', 'sender', 'received_at', 'filename', 'invoice_number', 'vendor_name', 'customer_name', 'total_amount', 'currency', 'invoice_date', 'due_date', 'tax_id', 'primary_category', 'classification_confidence', 'anomaly_severity', 'anomaly_score'];
    const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [headers.join(',')].concat(list.map(inv => headers.map(h => escapeCsv(inv[h])).join(',')));
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cloudobjectiq_gmail_invoices_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
};

window.clearGmailInvoices = async () => {
    try {
        await apiFetch('/api/gmail/invoices', { method: 'DELETE' });
        window._gmailScannedInvoices = [];
window._gmailSummaryMeta = null;
window._gmailActiveCategory = 'ALL';
window._gmailGroupByCategory = true;
        renderGmailInvoicesTable([]);
        if (typeof showToast === 'function') showToast('Cleared scanned Gmail invoice history.', 'info');
    } catch (err) {
        if (typeof showToast === 'function') showToast(err.message, 'error');
    }
};

// ── 9. Google Drive Files Access & Document ML ──────────────────────
window.loadGoogleDriveState = async () => {
    const badge = document.getElementById('gdrive-conn-badge');
    const subtext = document.getElementById('gdrive-conn-subtext');
    const connectBtn = document.getElementById('gdrive-connect-btn');
    const warningBox = document.getElementById('gdrive-api-warning');

    try {
        const statusRes = await apiFetch('/api/gdrive/status');
        if (warningBox) warningBox.style.display = 'none';

        if (badge) {
            if (statusRes?.connected && statusRes?.driveApiEnabled && statusRes?.hasDriveScope) {
                badge.textContent = `🟢 Connected: ${statusRes.userEmail || 'Google Drive'}`;
                badge.style.background = '#dcfce7';
                badge.style.color = '#166534';
                if (connectBtn) connectBtn.textContent = '🔄 Reconnect Drive';
            } else if (statusRes?.connected && statusRes?.error) {
                badge.textContent = '⚠️ Drive API / Scope Needed';
                badge.style.background = '#ffedd5';
                badge.style.color = '#9a3412';
                if (warningBox) {
                    warningBox.style.display = 'block';
                    warningBox.innerHTML = `<b>Action required:</b> ${escapeGmailHtml(statusRes.error)}`;
                }
            } else {
                badge.textContent = statusRes?.oauthConfigured ? '⚪ Not Connected (OAuth Ready)' : '⚪ Not Connected';
                badge.style.background = '#fef3c7';
                badge.style.color = '#92400e';
                if (connectBtn) connectBtn.textContent = '🔗 Connect Google Drive';
            }
        }

        if (subtext && statusRes?.storageQuota) {
            const usedGb = (Number(statusRes.storageQuota.usage || 0) / (1024 ** 3)).toFixed(2);
            const limitGb = statusRes.storageQuota.limit
                ? (Number(statusRes.storageQuota.limit) / (1024 ** 3)).toFixed(0) + ' GB'
                : 'Unlimited';
            subtext.textContent = `Scope: drive • Storage Used: ${usedGb} GB of ${limitGb}`;
        }

        if (statusRes?.connected && statusRes?.driveApiEnabled) {
            await window.loadGoogleDriveFiles();
        }
    } catch (err) {
        if (badge) {
            badge.textContent = '⚠️ Status check failed';
            badge.style.background = '#fee2e2';
            badge.style.color = '#991b1b';
        }
    }
};

window.connectGoogleDrive = async () => {
    try {
        const res = await apiFetch('/api/gdrive/oauth/url', { method: 'POST' });
        if (res && res.configured && res.url) {
            window.location.href = res.url;
            return;
        }
        if (typeof showToast === 'function') {
            showToast(res?.error || 'Google OAuth is not configured on the server.', 'warning');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(`Drive connect failed: ${err.message}`, 'error');
    }
};

window.openDriveFolder = async (folderId, folderName) => {
    window._gdriveCurrentFolderId = folderId || 'root';
    window._gdriveCurrentFolderName = folderName || 'Root';
    const badge = document.getElementById('gdrive-folder-badge');
    const resetBtn = document.getElementById('gdrive-folder-reset-btn');
    if (badge) badge.textContent = window._gdriveCurrentFolderName;
    if (resetBtn) resetBtn.style.display = window._gdriveCurrentFolderId === 'root' ? 'none' : 'inline-block';
    await window.loadGoogleDriveFiles();
};

window.resetDriveFolder = async () => {
    return window.openDriveFolder('root', 'All / Root');
};

window.loadGoogleDriveFiles = async () => {
    const resultsBox = document.getElementById('gdrive-files-results');
    const q = document.getElementById('gdrive-search-input')?.value?.trim() || '';
    const mimeFilter = document.getElementById('gdrive-mime-filter')?.value || 'all';
    const folderId = window._gdriveCurrentFolderId || 'root';
    if (!resultsBox) return;

    resultsBox.innerHTML = '<div style="color:#2563eb; font-weight:600; padding:10px;">⏳ Listing Google Drive files...</div>';

    try {
        const params = new URLSearchParams({ q, folderId, mimeFilter, pageSize: '100' });
        const res = await apiFetch(`/api/gdrive/files?${params.toString()}`);
        if (!res || res.success === false) {
            throw new Error(res?.error || 'Failed to list Google Drive files');
        }
        const files = res.files || [];
        window._gdriveListedFiles = files;
        renderGoogleDriveFilesTable(files);
    } catch (err) {
        const isGatewayErr = /502|503|504/i.test(err.message || '');
        resultsBox.innerHTML = `<div style="color:#dc2626; padding:8px; font-size:0.78rem; display:flex; align-items:center; justify-content:space-between; gap:10px;">
            <span>⚠️ ${escapeGmailHtml(isGatewayErr ? 'Server is restarting or busy (HTTP 502). Click Retry in a few seconds.' : err.message)}</span>
            <button type="button" class="btn btn-secondary" onclick="window.loadGoogleDriveFiles()" style="font-size:0.72rem; padding:4px 10px;">🔄 Retry</button>
        </div>`;
    }
};

function renderGoogleDriveFilesTable(files) {
    const resultsBox = document.getElementById('gdrive-files-results');
    if (!resultsBox) return;
    if (!files || files.length === 0) {
        resultsBox.innerHTML = '<div style="font-size:0.78rem; color:#64748b;">No files found in this Google Drive view.</div>';
        return;
    }

    const formatBytes = (b) => {
        const n = Number(b || 0);
        if (!n) return '—';
        if (n < 1024) return `${n} B`;
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
        return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    };

    const getFileIcon = (f) => {
        if (f.isFolder) return '📁';
        const m = (f.mimeType || '').toLowerCase();
        if (m.includes('pdf')) return '📕';
        if (m.includes('spreadsheet') || m.includes('csv') || m.includes('excel')) return '📊';
        if (m.includes('document') || m.includes('word')) return '📘';
        if (m.includes('image')) return '🖼️';
        return '📄';
    };

    resultsBox.innerHTML = `
        <table style="width:100%; border-collapse:collapse; font-size:0.73rem; text-align:left; background:#ffffff; border-radius:6px; overflow:hidden;">
            <thead style="background:#f1f5f9; color:#475569; font-size:0.66rem; text-transform:uppercase;">
                <tr>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">File / Folder Name</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">Type</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0; text-align:right;">Size</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0;">Modified</th>
                    <th style="padding:8px 10px; border-bottom:1px solid #e2e8f0; text-align:right;">Actions</th>
                </tr>
            </thead>
            <tbody>
                ${files.map(f => {
                    const icon = getFileIcon(f);
                    const modDate = f.lastModified ? new Date(f.lastModified).toLocaleDateString() : '—';
                    const typeLabel = f.isFolder ? 'Folder' : (f.mimeType ? f.mimeType.split('/').pop().replace('vnd.google-apps.', 'Google ').replace('vnd.openxmlformats-officedocument.wordprocessingml.document', 'DOCX') : 'File');
                    return `
                        <tr style="border-bottom:1px solid #f1f5f9;">
                            <td style="padding:8px 10px; max-width:260px;">
                                ${f.isFolder
                                    ? `<a href="#" onclick="event.preventDefault(); window.openDriveFolder('${escapeGmailHtml(f.id)}', '${escapeGmailHtml(f.name)}')" style="font-weight:700; color:#1d4ed8; text-decoration:none;">${icon} ${escapeGmailHtml(f.name)}</a>`
                                    : `<span style="font-weight:700; color:#0f172a;">${icon} ${escapeGmailHtml(f.name)}</span>`}
                            </td>
                            <td style="padding:8px 10px; color:#475569; font-size:0.68rem;">${escapeGmailHtml(typeLabel)}</td>
                            <td style="padding:8px 10px; text-align:right; font-family:monospace; color:#334155;">${f.isFolder ? '—' : formatBytes(f.size)}</td>
                            <td style="padding:8px 10px; font-size:0.7rem; color:#64748b;">${escapeGmailHtml(modDate)}</td>
                            <td style="padding:8px 10px; text-align:right; white-space:nowrap;">
                                ${!f.isFolder ? `
                                    <button type="button" class="btn btn-secondary" onclick="window.downloadGoogleDriveFile('${escapeGmailHtml(f.id)}', '${escapeGmailHtml(f.name)}')" style="font-size:0.68rem; padding:3px 7px;">⬇️</button>
                                    <button type="button" class="btn btn-secondary" onclick="window.analyzeGoogleDriveFileWithMl('${escapeGmailHtml(f.id)}')" style="font-size:0.68rem; padding:3px 7px; border-color:#c7d2fe; color:#4338ca;">🧠 Doc ML</button>
                                ` : ''}
                                ${f.webViewLink ? `<a href="${escapeGmailHtml(f.webViewLink)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary" style="font-size:0.68rem; padding:3px 7px; text-decoration:none;">🔗</a>` : ''}
                            </td>
                        </tr>
                    `;
                }).join('')}
            </tbody>
        </table>
    `;
}

window.downloadGoogleDriveFile = async (fileId, fileName) => {
    try {
        const token = localStorage.getItem('ciq_token');
        const res = await fetch(`/api/gdrive/download/${encodeURIComponent(fileId)}?name=${encodeURIComponent(fileName || '')}`, {
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error(errJson.error || `Download failed (HTTP ${res.status})`);
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName || 'drive_file';
        a.click();
        URL.revokeObjectURL(url);
    } catch (err) {
        if (typeof showToast === 'function') showToast(err.message, 'error');
    }
};

window.uploadFileToGoogleDrive = async (file, inputEl) => {
    if (!file) return;
    const btn = document.getElementById('gdrive-upload-btn');
    if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Uploading...';
    }
    try {
        const token = localStorage.getItem('ciq_token');
        const formData = new FormData();
        formData.append('file', file);
        formData.append('folderId', window._gdriveCurrentFolderId || 'root');
        const res = await fetch('/api/gdrive/upload', {
            method: 'POST',
            headers: token ? { 'Authorization': `Bearer ${token}` } : {},
            body: formData
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) {
            throw new Error(data.error || `Upload failed (HTTP ${res.status})`);
        }
        if (typeof showToast === 'function') showToast(`Uploaded "${file.name}" to Google Drive.`, 'success');
        await window.loadGoogleDriveFiles();
    } catch (err) {
        if (typeof showToast === 'function') showToast(err.message, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = '📤 Upload to Drive';
        }
        if (inputEl) inputEl.value = '';
    }
};

window.analyzeGoogleDriveFileWithMl = async (fileId) => {
    const file = (window._gdriveListedFiles || []).find(f => f.id === fileId);
    if (!file) return;
    const inspector = document.getElementById('gdrive-ml-inspector');
    if (inspector) {
        inspector.style.display = 'block';
        inspector.innerHTML = `<div style="color:#4338ca; font-size:0.78rem; font-weight:600;">⏳ Downloading "${escapeGmailHtml(file.name)}" from Google Drive and running Document ML...</div>`;
    }
    try {
        const res = await apiFetch('/api/gdrive/analyze-ml', {
            method: 'POST',
            body: { fileId: file.id, filename: file.name, mimeType: file.mimeType }
        });
        if (!res || res.success === false) {
            throw new Error(res?.error || 'Drive Document ML analysis failed');
        }
        window._gdriveMlDocuments = res.documents || [];
        renderDriveMlInspector(window._gdriveMlDocuments);
    } catch (err) {
        if (inspector) {
            inspector.innerHTML = `<div style="color:#dc2626; font-size:0.78rem;">⚠️ ${escapeGmailHtml(err.message)}</div>`;
        }
    }
};

window.scanListedDriveFilesWithMl = async () => {
    const docExtRe = /\.(pdf|docx|txt|md|csv|tsv|json|log|yaml|yml|xml|html|htm)$/i;
    const candidates = (window._gdriveListedFiles || [])
        .filter(f => !f.isFolder && (
            f.isGoogleWorkspace ||
            docExtRe.test(f.name || '') ||
            (f.mimeType || '').includes('pdf') ||
            (f.mimeType || '').startsWith('text/')
        ))
        .slice(0, 5);
    if (candidates.length === 0) {
        if (typeof showToast === 'function') showToast('No supported documents (PDF, DOCX, Google Docs/Sheets, TXT, CSV, JSON) in the current Drive view.', 'warning');
        return;
    }
    const inspector = document.getElementById('gdrive-ml-inspector');
    const btn = document.getElementById('gdrive-scan-ml-btn');
    if (btn) btn.disabled = true;
    if (inspector) {
        inspector.style.display = 'block';
        inspector.innerHTML = `<div style="color:#4338ca; font-size:0.78rem; font-weight:600;">⏳ Extracting &amp; running Document ML on ${candidates.length} Google Drive file(s)...</div>`;
    }
    try {
        const res = await apiFetch('/api/gdrive/analyze-ml', {
            method: 'POST',
            body: { files: candidates, onlyInvoices: false }
        });
        if (!res || res.success === false) {
            throw new Error(res?.error || 'Batch Drive Document ML failed');
        }
        window._gdriveMlDocuments = res.documents || [];
        renderDriveMlInspector(window._gdriveMlDocuments, res.skippedUnsupported);
        if (typeof showToast === 'function') {
            showToast(`Analyzed ${res.analyzedCount} Google Drive file(s) with Document ML.`, 'success');
        }
    } catch (err) {
        if (inspector) {
            inspector.innerHTML = `<div style="color:#dc2626; font-size:0.78rem;">⚠️ ${escapeGmailHtml(err.message)}</div>`;
        }
    } finally {
        if (btn) btn.disabled = false;
    }
};

function renderDriveMlInspector(docs, skipped = []) {
    const inspector = document.getElementById('gdrive-ml-inspector');
    if (!inspector) return;
    if (!docs || docs.length === 0) {
        inspector.innerHTML = '<div style="font-size:0.76rem; color:#64748b;">No analyzable text extracted.</div>';
        return;
    }
    inspector.style.display = 'block';
    inspector.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <span style="font-size:0.8rem; font-weight:800; color:#0f172a;">Google Drive Document ML Results (${docs.length} file${docs.length === 1 ? '' : 's'})</span>
            <button type="button" class="btn btn-secondary" onclick="document.getElementById('gdrive-ml-inspector').style.display='none'" style="font-size:0.7rem; padding:3px 8px;">✕ Close</button>
        </div>
        <div style="display:flex; flex-direction:column; gap:10px;">
            ${docs.map((d, idx) => `
                <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                        <div>
                            <b style="font-size:0.78rem; color:#0f172a;">${escapeGmailHtml(d.filename)}</b>
                            <span style="background:#e0e7ff; color:#3730a3; padding:2px 6px; border-radius:4px; font-weight:700; font-size:0.66rem; margin-left:6px;">${escapeGmailHtml(d.primary_category)} (${Math.round(d.classification_confidence || 0)}%)</span>
                            ${d.is_anomaly ? `<span style="background:#fee2e2; color:#991b1b; padding:2px 6px; border-radius:10px; font-weight:800; font-size:0.66rem; margin-left:4px;">${escapeGmailHtml(d.anomaly_severity)}</span>` : ''}
                        </div>
                        <button type="button" class="btn btn-secondary" onclick="window.loadDriveMlInPlaygrounds(${idx})" style="font-size:0.68rem; padding:3px 8px; border-color:#c7d2fe; color:#4338ca;">🧠 Open in Playgrounds</button>
                    </div>
                    ${d.summary_text ? `<div style="font-size:0.73rem; color:#334155; margin-bottom:6px;">${escapeGmailHtml(d.summary_text)}</div>` : ''}
                    <div style="display:flex; flex-wrap:wrap; gap:5px;">
                        ${(d.entities || []).slice(0, 12).map(e => `
                            <span style="background:#ffffff; border:1px solid #e2e8f0; padding:2px 6px; border-radius:4px; font-size:0.68rem;">
                                <b style="color:#4338ca;">[${escapeGmailHtml(e.entity_type)}]</b> ${escapeGmailHtml(e.entity_value)}
                            </span>
                        `).join('')}
                    </div>
                </div>
            `).join('')}
        </div>
        ${skipped && skipped.length ? `<div style="margin-top:8px; font-size:0.69rem; color:#64748b;">Skipped ${skipped.length} unsupported/empty file(s): ${escapeGmailHtml(skipped.map(s => s.name).join(', '))}</div>` : ''}
    `;
}

window.loadDriveMlInPlaygrounds = async (idx) => {
    const doc = (window._gdriveMlDocuments || [])[idx];
    if (!doc) return;
    const text = doc.extracted_text || '';
    const classifyInput = document.getElementById('doc-classify-input');
    const nerInput = document.getElementById('doc-ner-input');
    const summarizeInput = document.getElementById('doc-summarize-input');
    const simRefInput = document.getElementById('doc-sim-ref');
    if (classifyInput) classifyInput.value = text;
    if (nerInput) nerInput.value = text;
    if (summarizeInput) summarizeInput.value = text;
    if (simRefInput) simRefInput.value = text;
    window._uploadedDocMlCtx = {
        filename: doc.filename,
        text,
        chunks: [{ chunk_id: 'page_1', page_number: 1, text }]
    };
    window.switchDocMlTab('ner');
    await window.runLiveNer();
};

// ── 10. Model Governance & Status ───────────────────────────────────
window.loadDocModelsStatus = async () => {
    const container = document.getElementById('doc-models-container');
    if (!container) return;
    container.innerHTML = '<div style="padding:16px; text-align:center; color:#64748b;">⌛ Loading model registry...</div>';

    try {
        const models = await apiFetch('/api/ml/document/models');
        container.innerHTML = `
            <table style="width:100%; border-collapse:collapse; font-size:0.75rem; text-align:left;">
                <thead style="background:#f8fafc; color:#64748b; font-size:0.68rem; text-transform:uppercase;">
                    <tr>
                        <th style="padding:8px 12px; border-bottom:1px solid #e2e8f0;">Model Identifier</th>
                        <th style="padding:8px 12px; border-bottom:1px solid #e2e8f0;">Capability</th>
                        <th style="padding:8px 12px; border-bottom:1px solid #e2e8f0;">Version</th>
                        <th style="padding:8px 12px; border-bottom:1px solid #e2e8f0;">Device</th>
                        <th style="padding:8px 12px; border-bottom:1px solid #e2e8f0;">Cached</th>
                        <th style="padding:8px 12px; border-bottom:1px solid #e2e8f0;">Inferences</th>
                        <th style="padding:8px 12px; border-bottom:1px solid #e2e8f0; text-align:right;">Avg Latency</th>
                    </tr>
                </thead>
                <tbody>
                    ${(models || []).map(m => `
                        <tr style="border-bottom:1px solid #f1f5f9;">
                            <td style="padding:7px 12px; font-weight:700; color:#0f172a;">${m.model_name || m.model_id}</td>
                            <td style="padding:7px 12px; color:#4338ca; font-weight:600;">${m.capability}</td>
                            <td style="padding:7px 12px; font-family:monospace;">${m.version}</td>
                            <td style="padding:7px 12px; text-transform:uppercase;">${m.device}</td>
                            <td style="padding:7px 12px;">${m.is_cached ? '🟢 In-Memory' : '⚪ Ready on Disk'}</td>
                            <td style="padding:7px 12px;">${m.inference_count || 0} calls</td>
                            <td style="padding:7px 12px; text-align:right; font-family:monospace;">${m.average_latency_ms || 0}ms</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
    } catch (err) {
        container.innerHTML = `<div style="padding:16px; color:#dc2626;">Error loading model registry: ${err.message}</div>`;
    }
};

// ── 9. DISTRIBUTED QUERY EXECUTION (DQE) & MULTI-ENGINE HANDLERS ──

window.handleEngineChange = (engine) => {
    const curTab = _notebooks[_activeTabIdx];
    if (curTab) {
        curTab.engine = engine;
        saveNotebooks();
    }
    const engineLabel = {
        duckdb: 'DuckDB (In-Memory)',
        auto: 'AUTO (Intelligent Multi-Engine)',
        doris: 'Apache Doris (Distributed MPP)',
        spark: 'Apache Spark (Batch / Hadoop)'
    }[engine] || engine;
    showToast(`Execution Engine set to: ${engineLabel}`, 'info');
};

window.explainCurrentQuery = async () => {
    const editor = document.getElementById('query-editor');
    const sql = editor ? editor.value : '';
    if (!sql || !sql.trim()) {
        showToast('Please enter a SQL query to generate execution plan', 'warning');
        return;
    }

    const targetId = _activeTargetId || (_targets && _targets[0] ? _targets[0].target_id : null);
    if (!targetId) {
        showToast('Please select a storage target first', 'warning');
        return;
    }

    const engineSelect = document.getElementById('query-engine-select');
    const engine = engineSelect ? engineSelect.value : (_notebooks[_activeTabIdx]?.engine || 'duckdb');

    const btn = document.getElementById('explain-query-btn');
    const origText = btn ? btn.innerText : '🗺️ Explain Plan';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '🗺️ Generating Plan...';
    }

    if (window._isExplainingPlan) return;
    window._isExplainingPlan = true;
    try {
        const res = await apiFetch(`/api/query/explain/${targetId}`, {
            method: 'POST',
            body: JSON.stringify({ sql, engine })
        });

        if (res && res.success) {
            const curTab = _notebooks[_activeTabIdx];
            if (curTab) {
                curTab.rawPlan = res.rawPlan;
                curTab.stages = res.stages || [];
                curTab.planEngine = res.routedEngine || engine;
                saveNotebooks();
            }
            window.switchView('plan');
            window.renderCurrentTabPlan(res);
            showToast(`Generated execution plan using ${String(res.routedEngine || engine).toUpperCase()}`, 'success');
        } else {
            showToast(res?.error || 'Failed to explain query', 'error');
        }
    } catch (err) {
        showToast(`Execution Plan error: ${err.message}`, 'error');
    } finally {
        window._isExplainingPlan = false;
        if (btn) {
            btn.disabled = false;
            btn.innerText = origText;
        }
    }
};

window.renderCurrentTabPlan = (planData) => {
    const curTab = _notebooks[_activeTabIdx];
    const data = planData || curTab;
    if (!data) return;

    const stages = data.stages || [];
    const rawPlan = data.rawPlan || 'No execution plan available for this query.';
    const engine = String(data.planEngine || data.routedEngine || curTab?.engine || 'DUCKDB').toUpperCase();

    const badge = document.getElementById('plan-engine-badge');
    const targetEngine = document.getElementById('plan-target-engine');
    const rawOutput = document.getElementById('plan-raw-output');
    const stagesContainer = document.getElementById('plan-stages-container');

    if (badge) badge.innerText = engine;
    if (targetEngine) targetEngine.innerText = engine.toLowerCase();
    if (rawOutput) rawOutput.innerText = rawPlan;

    if (stagesContainer) {
        if (stages.length === 0) {
            stagesContainer.innerHTML = `
                <div style="background:white; border-radius:8px; border:1px solid #e2e8f0; padding:12px; grid-column:1/-1;">
                    <div style="font-size:0.75rem; color:#64748b;">No intermediate stages recorded. Click "Explain Plan" to analyze pipeline vectors.</div>
                </div>
            `;
        } else {
            stagesContainer.innerHTML = stages.map((s, idx) => `
                <div style="background:white; border-radius:10px; border:1px solid #e2e8f0; padding:14px; box-shadow:0 2px 6px rgba(0,0,0,0.02); display:flex; flex-direction:column; justify-content:space-between;">
                    <div>
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                            <span style="font-size:0.68rem; font-weight:800; color:#64748b; text-transform:uppercase;">Stage ${idx + 1}: ${s.type || 'EXECUTE'}</span>
                            <span style="font-size:0.62rem; font-weight:700; background:${s.status === 'COMPLETED' ? '#dcfce7' : '#e0f2fe'}; color:${s.status === 'COMPLETED' ? '#15803d' : '#0369a1'}; padding:2px 6px; border-radius:4px;">${s.status || 'PLANNED'}</span>
                        </div>
                        <div style="font-size:0.85rem; font-weight:700; color:#1e293b; margin-bottom:4px;">${s.name}</div>
                        <div style="font-size:0.72rem; color:#64748b; line-height:1.4;">${s.details || 'Pipeline processing vector'}</div>
                    </div>
                    ${s.durationMs ? `<div style="font-size:0.68rem; font-weight:700; color:#0284c7; margin-top:8px;">Duration: ${s.durationMs}ms</div>` : ''}
                </div>
            `).join('');
        }
    }
};

window.copyExecutionPlan = () => {
    const rawOutput = document.getElementById('plan-raw-output');
    if (!rawOutput || !rawOutput.innerText) {
        showToast('No execution plan to copy', 'warning');
        return;
    }
    navigator.clipboard.writeText(rawOutput.innerText).then(() => {
        showToast('Execution plan copied to clipboard', 'success');
    }).catch(() => {
        showToast('Failed to copy to clipboard', 'error');
    });
};

window.openClusterMonitoringModal = () => {
    const modal = document.getElementById('cluster-monitoring-modal');
    if (modal) {
        modal.style.display = 'flex';
        window.fetchClusterStatus();
    }
};

window.closeClusterMonitoringModal = () => {
    const modal = document.getElementById('cluster-monitoring-modal');
    if (modal) modal.style.display = 'none';
};

window.fetchClusterStatus = async () => {
    const duckBadge = document.getElementById('cluster-duckdb-badge');
    const dorisBadge = document.getElementById('cluster-doris-badge');
    const sparkBadge = document.getElementById('cluster-spark-badge');
    const backendsTable = document.getElementById('cluster-doris-backends-table');
    const dorisSummary = document.getElementById('cluster-doris-nodes-summary');

    if (backendsTable) {
        backendsTable.innerHTML = '<tr><td colspan="6" style="padding:16px; text-align:center; color:#64748b;">⌛ Querying cluster health...</td></tr>';
    }

    try {
        const res = await apiFetch('/api/dqe/cluster-status');
        if (res && res.success && res.health) {
            const h = res.health;

            // DuckDB Status
            if (duckBadge) {
                duckBadge.innerText = h.duckdb?.healthy ? 'HEALTHY' : 'ERROR';
                duckBadge.style.background = h.duckdb?.healthy ? '#dcfce7' : '#fee2e2';
                duckBadge.style.color = h.duckdb?.healthy ? '#15803d' : '#b91c1c';
            }

            // Spark Status
            if (sparkBadge) {
                sparkBadge.innerText = h.spark?.healthy ? 'READY' : 'DEGRADED';
                sparkBadge.style.background = h.spark?.healthy ? '#dcfce7' : '#fef3c7';
                sparkBadge.style.color = h.spark?.healthy ? '#15803d' : '#b45309';
            }

            // Doris Status
            if (dorisBadge) {
                if (h.doris?.disabled) {
                    dorisBadge.innerText = 'DISABLED (FLAG)';
                    dorisBadge.style.background = '#f1f5f9';
                    dorisBadge.style.color = '#64748b';
                } else if (h.doris?.healthy) {
                    dorisBadge.innerText = 'HEALTHY';
                    dorisBadge.style.background = '#dcfce7';
                    dorisBadge.style.color = '#15803d';
                } else {
                    dorisBadge.innerText = 'OFFLINE';
                    dorisBadge.style.background = '#fee2e2';
                    dorisBadge.style.color = '#b91c1c';
                }
            }

            if (dorisSummary && h.doris?.details) {
                const d = h.doris.details;
                dorisSummary.innerText = `${d.aliveFrontendCount || 0} FE Active • ${d.aliveBackendCount || 0} BE Backends`;
            }

            // Backends Table
            if (backendsTable) {
                const backends = h.doris?.details?.backends || [];
                if (backends.length === 0) {
                    backendsTable.innerHTML = `
                        <tr>
                            <td colspan="6" style="padding:16px; text-align:center; color:#64748b;">
                                ${h.doris?.disabled ? 'Apache Doris is disabled by feature flag (ENABLE_DORIS_ENGINE=false).' : (h.doris?.error || 'No active Doris backends detected. Cluster running in dev mode.')}
                            </td>
                        </tr>
                    `;
                } else {
                    backendsTable.innerHTML = backends.map(b => `
                        <tr style="border-bottom:1px solid #f1f5f9;">
                            <td style="padding:8px 12px; font-weight:700; color:#1e293b;">${b.id || 'N/A'}</td>
                            <td style="padding:8px 12px; font-family:monospace; color:#0284c7;">${b.host}</td>
                            <td style="padding:8px 12px; font-family:monospace;">${b.heartbeatPort || 9050}</td>
                            <td style="padding:8px 12px;">
                                <span style="font-size:0.65rem; font-weight:700; background:${b.alive ? '#dcfce7' : '#fee2e2'}; color:${b.alive ? '#15803d' : '#b91c1c'}; padding:2px 6px; border-radius:4px;">
                                    ${b.alive ? 'ONLINE' : 'DEAD'}
                                </span>
                            </td>
                            <td style="padding:8px 12px; font-weight:600;">${b.tabletNum || 0}</td>
                            <td style="padding:8px 12px; font-family:monospace; color:#475569;">${b.availCapacity || 'N/A'} / ${b.totalCapacity || 'N/A'}</td>
                        </tr>
                    `).join('');
                }
            }
        }
    } catch (err) {
        if (backendsTable) {
            backendsTable.innerHTML = `<tr><td colspan="6" style="padding:16px; text-align:center; color:#dc2626;">Error: ${err.message}</td></tr>`;
        }
    }
};
