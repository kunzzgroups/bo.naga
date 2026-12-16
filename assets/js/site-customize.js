(function () {
const NAGA_API_CONFIG = (window.API_CONFIG || (typeof API_CONFIG !== 'undefined' ? API_CONFIG : {}));
const API_CUSTOMIZE_MAIN_LAYOUT_URL =
    (NAGA_API_CONFIG.BASE_URL || 'https://bo.corepayx.com/api') +
    ((NAGA_API_CONFIG.ENDPOINTS && NAGA_API_CONFIG.ENDPOINTS.CUSTOMIZE_MAIN_LAYOUT) || '/customize/main-layout');

(function () {
    const i18nText = s => (window.MainI18n && typeof window.MainI18n.translate === 'function') ? window.MainI18n.translate(s) : s;
    const ACTIVE_BRAND_ID = (window.BO_BRAND && BO_BRAND.activeId ? BO_BRAND.activeId() : 1);
    const STORAGE_KEY = 'naga_main_layout_customize_files:' + ACTIVE_BRAND_ID;
    const LAYOUT = window.SITE_CUSTOMIZE_LAYOUT;
    const mount = document.querySelector('.brand-assets-card');
    const statusBox = document.getElementById('customizeStatus');
    const saveBtn = document.getElementById('saveCustomizeBtn');
    const resetLayoutBtn = document.getElementById('resetAssetLayoutBtn');
    const assetsPanel = document.getElementById('main-layout');

    function cleanCustomBaseUrl(value) {
        const fallback = 'https://corepayx.com/assets/custom/images';
        const text = String(value || '').trim();
        if (!text || text === 'undefined' || text === 'null') return fallback;
        return text.replace(/\/+$/, '');
    }

    const CUSTOM_ASSET_BASE_URL = cleanCustomBaseUrl(NAGA_API_CONFIG.CUSTOM_ASSET_BASE_URL);

    function assetUrl(fileName) {
        if (ACTIVE_BRAND_ID !== 1) return '';
        const cleanFileName = String(fileName || '').replace(/^\/+/, '');
        return CUSTOM_ASSET_BASE_URL + '/' + cleanFileName + '?v=1.0.0';
    }

    function normalizeUrl(value) {
        if (!value) return '';

        let url = String(value).trim();

        // Old saved/local values may point to BO domain or a relative ../naga path.
        // Force all custom image previews to the real frontend asset domain.
        url = url.replace(/^https?:\/\/bo\.corepayx\.com\/assets\/custom\/images/i, CUSTOM_ASSET_BASE_URL);
        url = url.replace(/^https?:\/\/www\.corepayx\.com\/assets\/custom\/images/i, CUSTOM_ASSET_BASE_URL);
        url = url.replace(/^https?:\/\/corepayx\.com\/assets\/custom\/images/i, CUSTOM_ASSET_BASE_URL);
        url = url.replace(/^\.\.\/naga\/assets\/custom\/images/i, CUSTOM_ASSET_BASE_URL);
        url = url.replace(/^\/assets\/custom\/images/i, CUSTOM_ASSET_BASE_URL);
        url = url.replace(/^assets\/custom\/images/i, CUSTOM_ASSET_BASE_URL);
        if (/^\/assets\/custom\/brands\//i.test(url)) url = 'https://titanx7.com' + url;
        if (/^assets\/custom\/brands\//i.test(url)) url = 'https://titanx7.com/' + url;

        return url.replace(/([^:])\/\/+/g, '$1/');
    }

    let assets = [];
    const fields = {};
    const selectedFiles = {};
    const fieldToFileKey = {};
    let defaultSettings = { version: '1.0.0' };
    let latestSettings = { version: '1.0.0' };
    let uploadBound = false;
    let apiLoaded = false;

    function rebuildAssetIndex() {
        assets = LAYOUT ? LAYOUT.flattenAssets(assetUrl) : [];
        Object.keys(fields).forEach((k) => delete fields[k]);
        Object.keys(fieldToFileKey).forEach((k) => delete fieldToFileKey[k]);
        defaultSettings = { version: latestSettings.version || '1.0.0' };
        assets.forEach((asset) => {
            fields[asset.field] = document.getElementById(asset.field);
            if (!(asset.fileKey in selectedFiles)) selectedFiles[asset.fileKey] = null;
            fieldToFileKey[asset.field] = asset.fileKey;
            defaultSettings[asset.field] = normalizeUrl(asset.fallback);
        });
    }

    function setStatus(message, type) {
        if (!statusBox) return;
        statusBox.textContent = message || '';
        statusBox.className = 'custom-status' + (type ? ' ' + type : '');
    }

    function updateAssetText(key, text, selected) {
        const label = document.querySelector('[data-asset-text="' + key + '"]');
        if (!label) return;
        label.textContent = text || 'Current image loaded';
        label.classList.toggle('selected', !!selected);
    }

    function updatePreview(key, url) {
        const img = document.querySelector('[data-preview="' + key + '"]');
        if (!img) return;
        const wrap = img.closest('.asset-preview');
        const cleanUrl = (url || '').trim();

        img.onerror = null;
        img.onload = null;
        wrap.classList.remove('has-image', 'preview-error');

        if (!cleanUrl) {
            img.removeAttribute('src');
            return;
        }

        img.onload = function () {
            wrap.classList.add('has-image');
            wrap.classList.remove('preview-error');
        };

        img.onerror = function () {
            img.removeAttribute('src');
            wrap.classList.remove('has-image');
            wrap.classList.add('preview-error');
        };

        img.src = cleanUrl;
    }

    function setSettings(settings) {
        const data = Object.assign({}, defaultSettings, settings || {});
        latestSettings = data;
        assets.forEach((asset) => {
            const input = fields[asset.field];
            if (!input) return;
            input.value = normalizeUrl(data[asset.field] || '');
            updateAssetText(asset.field, data[asset.field] ? 'Current ' + asset.label + ' uploaded' : 'No ' + asset.label + ' uploaded', false);
            updatePreview(asset.field, input.value);
        });
    }

    function snapshotSettings() {
        const data = Object.assign({}, latestSettings);
        assets.forEach((asset) => {
            const input = fields[asset.field];
            if (input) data[asset.field] = input.value;
        });
        return data;
    }

    function bindUploadRows() {
        document.querySelectorAll('.asset-upload-row').forEach((row) => {
            if (row.dataset.bound === '1') return;
            row.dataset.bound = '1';
            const fieldKey = row.dataset.field;
            const fileKey = fieldToFileKey[fieldKey];
            const fileInput = row.querySelector('.asset-file');
            const chooseBtn = row.querySelector('.choose-btn');
            const clearBtn = row.querySelector('.upload-asset-btn');

            if (!fieldKey || !fileKey || !fileInput || !chooseBtn || !clearBtn) return;

            chooseBtn.addEventListener('click', () => fileInput.click());

            fileInput.addEventListener('change', () => {
                const file = fileInput.files[0] || null;
                if (!file) return;

                if (!isAllowedByInputAccept(file, fileInput.accept)) {
                    setStatus('This file type is not allowed. Please choose JPG, JPEG, PNG, WEBP or GIF only.', 'error');
                    fileInput.value = '';
                    selectedFiles[fileKey] = null;
                    return;
                }

                selectedFiles[fileKey] = file;
                updatePreview(fieldKey, URL.createObjectURL(file));
                updateAssetText(fieldKey, file.name + ' selected', true);
                setSaveButtonDefault();
                setStatus(i18nText('{file} selected. Click Save to upload.').replace('{file}', () => file.name), '');
            });

            clearBtn.addEventListener('click', () => {
                selectedFiles[fileKey] = null;
                fileInput.value = '';
                updatePreview(fieldKey, (fields[fieldKey] && fields[fieldKey].value.trim()) || '');
                updateAssetText(fieldKey, 'Current image loaded', false);
                setSaveButtonDefault();
                setStatus('Selected file cleared.', '');
            });
        });
        uploadBound = true;
    }

    function remountLayout(message) {
        if (!LAYOUT || !mount) return;
        const snap = snapshotSettings();
        LAYOUT.render(mount, ACTIVE_BRAND_ID);
        rebuildAssetIndex();
        if (!fields.logoUrl) return;
        setSettings(snap);
        bindUploadRows();
        LAYOUT.bindArrange(mount, ACTIVE_BRAND_ID, () => remountLayout('Layout updated. Placement saved in this browser.'));
        if (message) setStatus(message, 'success');
    }

    if (LAYOUT && mount) {
        LAYOUT.render(mount, ACTIVE_BRAND_ID);
    }
    rebuildAssetIndex();

    if (!fields.logoUrl) return;

    function saveLocal(settings) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    }

    function loadSettings() {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
            setSettings(Object.keys(saved).length ? saved : defaultSettings);
        } catch (e) {
            setSettings(defaultSettings);
        }
    }

    function getFirstValue(source, keys) {
        for (const key of keys) {
            if (source && source[key]) return source[key];
        }
        return '';
    }

    function applyApiResponse(json) {
        const data = json && json.data ? json.data : json || {};
        const version = data.version || defaultSettings.version;
        const responseAssets = data.assets || data;
        const next = { version };

        assets.forEach((asset) => {
            const keys = asset.apiKeys || [asset.field, asset.fileKey];
            const fallback = String(defaultSettings[asset.field] || '').replace('1.0.0', version);
            next[asset.field] = normalizeUrl(getFirstValue(responseAssets, keys) || fallback);
        });

        setSettings(next);
        saveLocal(next);
    }

    function setSaveButtonDefault() {
        if (!saveBtn) return;
        saveBtn.disabled = false;
        saveBtn.classList.remove('success');
        saveBtn.classList.add('primary');
        saveBtn.innerHTML = '<i class="bi bi-save"></i> Save';
    }

    function setSaveButtonSuccess() {
        if (!saveBtn) return;
        saveBtn.disabled = false;
        saveBtn.classList.remove('primary');
        saveBtn.classList.add('success');
        saveBtn.innerHTML = '<i class="bi bi-check-circle-fill"></i> Saved';
    }


    function isAllowedByInputAccept(file, accept) {
        const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        const fileName = (file.name || '').toLowerCase();
        const fileType = (file.type || '').toLowerCase();
        const hasAllowedExtension = allowedExtensions.some(ext => fileName.endsWith(ext));
        const hasAllowedType = allowedTypes.includes(fileType);

        if (!hasAllowedExtension || (fileType && !hasAllowedType)) {
            return false;
        }

        if (!accept || accept.trim() === '') return true;

        const rules = accept.split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
        return rules.some((rule) => {
            if (rule === '*/*') return true;
            if (rule.endsWith('/*')) return fileType.startsWith(rule.slice(0, -1));
            if (rule.startsWith('.')) return fileName.endsWith(rule);
            return fileType === rule;
        });
    }

    async function saveMainLayout() {
        const formData = new FormData();
        let hasFile = false;
        let isSaved = false;

        Object.keys(selectedFiles).forEach((key) => {
            if (selectedFiles[key]) {
                formData.append(key, selectedFiles[key]);
                hasFile = true;
            }
        });

        if (!hasFile) {
            setStatus('Please choose at least one image to upload.', 'error');
            return;
        }

        saveBtn.disabled = true;
        saveBtn.classList.remove('success');
        saveBtn.classList.add('primary');
        saveBtn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving...';

        try {
            const res = await fetch(API_CUSTOMIZE_MAIN_LAYOUT_URL, {
                method: 'POST',
                body: formData
            });

            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(json.message || 'Save failed');
            }

            applyApiResponse(json);

            Object.keys(selectedFiles).forEach((key) => {
                selectedFiles[key] = null;
            });
            document.querySelectorAll('.asset-file').forEach((input) => {
                input.value = '';
            });

            isSaved = true;
            setSaveButtonSuccess();
            setStatus('Saved successfully. Main layout images updated.', 'success');
        } catch (err) {
            setStatus(err.message || 'Save failed. Please check Spring Boot API and CORS.', 'error');
        } finally {
            if (!isSaved) {
                setSaveButtonDefault();
            }
        }
    }

    bindUploadRows();
    if (LAYOUT && mount) {
        LAYOUT.bindArrange(mount, ACTIVE_BRAND_ID, () => remountLayout('Layout updated. Placement saved in this browser.'));
    }

    saveBtn.addEventListener('click', saveMainLayout);
    resetLayoutBtn?.addEventListener('click', () => {
        if (!LAYOUT) return;
        LAYOUT.resetPlacement(ACTIVE_BRAND_ID);
        remountLayout('Layout reset to default zones.');
    });

    loadSettings();
    // Always revalidate from the current brand API. Local storage is only a fast
    // first paint and is separated per brand, so TitanX assets cannot leak into
    // a newly selected branding.
    fetch(API_CUSTOMIZE_MAIN_LAYOUT_URL, {cache:'no-cache'})
      .then(res => res.ok ? res.json() : Promise.reject(new Error('Load failed')))
      .then((json) => {
        apiLoaded = true;
        applyApiResponse(json);
      })
      .catch(() => {});

    document.querySelectorAll('.custom-tabs[aria-label="Asset language"] .custom-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            const locale = btn.dataset.locale;
            if (!locale) return;
            document.querySelectorAll('.custom-tabs[aria-label="Asset language"] .custom-tab').forEach((item) => {
                item.classList.toggle('active', item === btn);
                item.setAttribute('aria-selected', item === btn ? 'true' : 'false');
            });
            if (assetsPanel) assetsPanel.setAttribute('data-assets-locale', locale);
        });
    });
})();


(function () {
    const saveBtn = document.getElementById('saveSectionBtn');
    const reloadBtn = document.getElementById('reloadSectionBtn');
    const hideCheckInBtn = document.getElementById('hideCheckInLayoutBtn');
    const htmlEditor = document.getElementById('sectionHtmlEditor');
    const cssEditor = document.getElementById('sectionCssEditor');
    const jsEditor = document.getElementById('sectionJsEditor');
    const statusBox = document.getElementById('sectionCustomizeStatus');
    const currentName = document.getElementById('currentSectionName');
    const currentKey = document.getElementById('currentSectionKey');
    const sectionBtns = document.querySelectorAll('.layout-section-item');
    const codeGrid = document.getElementById('layoutCodeGrid');
    const htmlPane = document.querySelector('[data-code-pane="html"]');
    const cssPane = document.querySelector('[data-code-pane="css"]');
    const jsPane = document.querySelector('[data-code-pane="js"]');

    if (!saveBtn || !htmlEditor || !cssEditor || !jsEditor) return;

    const API_CUSTOMIZE_SECTION_URL = (NAGA_API_CONFIG.BASE_URL || 'https://bo.corepayx.com/api') + ((NAGA_API_CONFIG.ENDPOINTS && NAGA_API_CONFIG.ENDPOINTS.CUSTOMIZE_SECTION) || '/customize/section');

    const scopePanel = document.getElementById('layoutScopePanel');
    const scopeSelectors = document.getElementById('layoutScopeSelectors');
    const templateSelect = document.getElementById('layoutTemplateSelect');
    const merchantSelect = document.getElementById('layoutMerchantSelect');
    const scopeSummary = document.getElementById('layoutScopeSummary');
    const scopeLocation = document.getElementById('layoutScopeLocation');
    const scopeStorage = document.getElementById('layoutScopeStorage');
    const catalog = window.NAGA_LAYOUT_SCOPE;
    let scopeBrands = [], scopeBrand = null, scopeTemplate = '', scopeReady = !scopePanel, scopePlatform = false, cleanDraft = null;
    const mainScope = !!scopePanel?.dataset.mainLayoutEditor;
    function brandScopedHeaders(extra) {
        const headers = Object.assign({}, (window.BO_AUTH && BO_AUTH.authHeader ? BO_AUTH.authHeader() : {}), extra || {});
        // Tenant/Brand Owner accounts are permanently scoped to their own brand. Never let a
        // stale bo_active_brand_id from a previous MAIN/ROOT session decide where CSS is saved.
        // Platform accounts may still use the explicitly selected active brand.
        const user = (window.BO_AUTH && BO_AUTH.user ? BO_AUTH.user() : {}) || {};
        const roleType = String(user.roleType || '').toUpperCase();
        const platform = user.rootAdmin === true || Number(user.rootAdmin) === 1 || user.masterAdmin === true || Number(user.masterAdmin) === 1 || roleType === 'ROOT' || roleType === 'MASTER' || roleType === 'MAIN';
        const tenantId = Number(user.brandId || user.adminBrandId || 0);
        const activeId = Number((window.BO_BRAND && BO_BRAND.activeId ? BO_BRAND.activeId() : localStorage.getItem('bo_active_brand_id')) || 1) || 1;
        const id = !platform && tenantId > 0 ? tenantId : activeId;
        headers['X-Brand-Id'] = scopePanel ? (scopeBrand?.id || '') : String(id);
        return headers;
    }
    // Generated from T31 lib/t31-react-settings.ts. Keep BO and React validation identical.
    const t31SettingsValidation = (() => { const exports = {};
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.emptyT31Settings = exports.T31_IMAGE_SLOTS = exports.T31_LINKS = exports.T31_SECTIONS = exports.T31_BRAND_ID = exports.T31_SETTINGS_PATH = void 0;
exports.safeT31Image = safeT31Image;
exports.safeT31Link = safeT31Link;
exports.parseT31Settings = parseT31Settings;
exports.t31Asset = t31Asset;
exports.t31Slot = t31Slot;
exports.t31BackgroundUrl = t31BackgroundUrl;
exports.t31AssetVar = t31AssetVar;
exports.t31SettingsCss = t31SettingsCss;
exports.decodeT31Section = decodeT31Section;
exports.t31LiteralKey = t31LiteralKey;
exports.t31Literal = t31Literal;
/** Presentation only. This key is stored using Naga's existing brand-scoped section API. */
exports.T31_SETTINGS_PATH = '/api/customize/section?key=t31-react-settings';
exports.T31_BRAND_ID = 28;
exports.T31_SECTIONS = ['home-hero', 'home-member', 'home-social', 'home-casino', 'home-sports', 'home-promotion', 'home-bonus', 'home-recent', 'home-hot', 'home-featured', 'footer-buy', 'footer-welcome', 'footer-more', 'footer-support', 'footer-app', 'footer-desktop', 'footer-community', 'footer-currency', 'footer-legal-copy', 'download-bar'];
exports.T31_LINKS = ['home-casino', 'home-sports', 'home-promotion', 'home-bonus', 'footer-buy', 'footer-welcome', 'footer-more', 'footer-support', 'footer-app', 'footer-desktop', 'download-bar'];
exports.T31_IMAGE_SLOTS = ["home-hero-desktop", "home-hero-mobile", "home-promotion-bg", "home-bonus-bg", "home-casino-bg", "home-sports-bg", "home-promotion-mobile-bg", "home-bonus-mobile-bg", "home-casino-icon", "home-sports-icon", "footer-buy-bg", "footer-welcome-bg", "footer-more-bg", "footer-support-bg", "footer-app-bg", "footer-desktop-bg", "footer-app-art", "footer-desktop-art", "footer-buy-button", "footer-welcome-button", "footer-more-button", "footer-support-button", "footer-app-button", "footer-desktop-button", "site-bg-desktop", "site-bg-mobile", "header-login-desktop", "header-register-desktop", "header-login-mobile", "header-register-mobile", "home-register-desktop", "home-deposit-desktop", "home-withdraw-desktop", "home-register-mobile", "home-deposit-mobile", "support-fab", "download-bar-bg", "favicon", "footer-coin-0", "footer-coin-1", "footer-coin-2", "footer-coin-3", "footer-coin-4", "footer-coin-5", "footer-coin-6", "footer-coin-7", "footer-coin-8", "footer-coin-9", "footer-coin-10", "footer-coin-11", "footer-coin-12", "footer-coin-13", "cms-about-us-hero", "cms-faq-hero", "cms-tnc-hero", "cms-contact-us-hero", "cms-event-hero", "cms-tournament-hero", "cms-blog-hero", "cms-affiliate-hero", "cms-matches-hero", "cms-reviews-hero", "cms-announcement-hero", "cms-privacy-policy-hero", "cms-terms-and-conditions-hero"];
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const safeKey = (k) => !['__proto__', 'constructor', 'prototype'].includes(k);
const emptyT31Settings = () => ({ texts: { zh: {}, en: {} }, images: {}, sections: {}, links: {} });
exports.emptyT31Settings = emptyT31Settings;
const safeURLChars = (v) => v.length <= 2048 && !/[\s\u0000-\u001f\u007f<>"'\\()]/.test(v);
function safeT31Image(v) {
    if (typeof v !== 'string' || !safeURLChars(v) || !v)
        return false;
    if (/^\/(?:assets|uploads|api\/public\/custom-assets)\//.test(v) && !v.includes('..') && !/%(?:2e|2f|5c)/i.test(v))
        return true;
    try {
        const u = new URL(v);
        return u.protocol === 'https:' && !u.username && !u.password;
    }
    catch {
        return false;
    }
}
function safeT31Link(v) {
    if (typeof v !== 'string' || !safeURLChars(v) || !/^\/(?!\/)/.test(v) || /%(?:2e|2f|5c|0[ad])/i.test(v) || v.includes('..'))
        return false;
    // Only presentation destinations. Never allow arbitrary URL schemes, API calls or legacy locale prefixes.
    return /^(?:\/(?:casino(?:\/search2?)?|sports(?:-page)?|bonus|promotion|vip|game-list|refer-earn|contact-us|chat|deposit|about-us|faq|tnc|t1\/[a-z0-9-]+|group\/(?:category|provider|slug)\/[a-zA-Z0-9_-]+)?)(?:\?[^#]*)?(?:#[a-zA-Z0-9_-]+)?$/.test(v);
}
function parseT31Settings(raw) {
    const settings = (0, exports.emptyT31Settings)(), errors = [];
    if (typeof raw === 'string') {
        if (!raw.trim())
            return { settings, errors };
        if (raw.length > 100000)
            return { settings, errors: ['Configuration exceeds 100000 characters'] };
        try {
            raw = JSON.parse(raw);
        }
        catch {
            return { settings, errors: ['Invalid JSON'] };
        }
    }
    if (!record(raw))
        return { settings, errors: ['Expected a JSON object'] };
    for (const k of Object.keys(raw))
        if (!['texts', 'images', 'sections', 'links'].includes(k))
            errors.push('Unknown field: ' + k);
    if (raw.texts !== undefined) {
        if (!record(raw.texts))
            errors.push('texts must be an object');
        else
            for (const [lang, values] of Object.entries(raw.texts)) {
                if ((lang !== 'zh' && lang !== 'en') || !record(values)) {
                    errors.push('Invalid language: ' + lang);
                    continue;
                }
                for (const [k, v] of Object.entries(values)) {
                    if (!safeKey(k) || !/^[a-zA-Z0-9_.-]{1,160}$/.test(k) || typeof v !== 'string' || v.length > 4000)
                        errors.push('Invalid text: ' + lang + '.' + k);
                    else
                        settings.texts[lang][k] = v;
                }
            }
    }
    for (const group of ['images', 'sections', 'links']) {
        const values = raw[group];
        if (values === undefined)
            continue;
        if (!record(values)) {
            errors.push(group + ' must be an object');
            continue;
        }
        for (const [k, v] of Object.entries(values)) {
            if (group === 'images') {
                if (!safeKey(k) || !(/^(?:\/assets\/[a-zA-Z0-9_./%-]+|icon:[a-zA-Z0-9_-]+)$/.test(k) || (k.startsWith('slot:') && exports.T31_IMAGE_SLOTS.includes(k.slice(5)))) || k.includes('..') || !safeT31Image(v))
                    errors.push('Invalid image: ' + k);
                else
                    settings.images[k] = v;
            }
            else if (group === 'sections') {
                if (!exports.T31_SECTIONS.includes(k) || typeof v !== 'string' || !['show', 'hide', 'desktop', 'mobile'].includes(v))
                    errors.push('Invalid section: ' + k);
                else
                    settings.sections[k] = v;
            }
            else {
                if (!exports.T31_LINKS.includes(k) || !safeT31Link(v))
                    errors.push('Invalid link: ' + k);
                else
                    settings.links[k] = v;
            }
        }
    }
    return { settings: errors.length ? (0, exports.emptyT31Settings)() : settings, errors };
}
function t31Asset(settings, source) {
    if (!source || !source.startsWith('/assets/'))
        return source;
    return Object.hasOwn(settings.images, source) ? settings.images[source] : source;
}
function t31Slot(settings, key, fallback) {
    const k = 'slot:' + key;
    return Object.hasOwn(settings.images, k) ? settings.images[k] : fallback;
}
function t31BackgroundUrl(settings, key) {
    const src = t31Slot(settings, key);
    return src && safeT31Image(src) ? `url("${src}")` : undefined;
}
function t31AssetVar(source) { return '--t31-image-' + Array.from(source).map(c => c.charCodeAt(0).toString(16)).join('-'); }
function t31SettingsCss(settings) {
    const variables = Object.entries(settings.images).filter(([k, v]) => k.startsWith('/assets/') && safeT31Image(v)).map(([k, v]) => `${t31AssetVar(k)}:url("${v}");`).join('');
    const desktop = [], mobile = [], all = [], footerWide = [];
    const backgroundKeys = ['home-promotion-bg', 'home-bonus-bg', 'home-casino-bg', 'home-sports-bg', 'home-promotion-mobile-bg', 'home-bonus-mobile-bg', 'footer-buy-bg', 'footer-welcome-bg', 'footer-more-bg', 'footer-support-bg', 'footer-app-bg', 'footer-desktop-bg', 'download-bar-bg'];
    for (const key of backgroundKeys) {
        const url = t31BackgroundUrl(settings, key);
        if (url)
            all.push(`[data-t31-background="${key}"]{background-image:${url}!important;background-position:center!important;background-size:cover!important;background-repeat:no-repeat!important;}`);
    }
    for (const [key, rules] of [['site-bg-desktop', desktop], ['site-bg-mobile', mobile]]) {
        const url = t31BackgroundUrl(settings, key);
        if (url)
            rules.push(`[data-t31-site-shell]{background-image:${url}!important;background-size:cover!important;background-position:center top!important;background-repeat:no-repeat!important;}`);
    }
    for (const key of exports.T31_SECTIONS) {
        const mode = settings.sections[key], selector = `[data-t31-section="${key}"]{display:none!important;}`;
        if (mode === 'hide')
            all.push(selector);
        else if (mode === 'desktop')
            mobile.push(selector);
        else if (mode === 'mobile')
            desktop.push(selector);
    }
    // Collapse empty optional groups without changing the untouched/default layout.
    const hiddenAt = (key, device) => settings.sections[key] === 'hide' || settings.sections[key] === (device === 'desktop' ? 'mobile' : 'desktop');
    for (const device of ['desktop', 'mobile']) {
        const rules = device === 'desktop' ? desktop : mobile;
        const promo = hiddenAt('home-promotion', device), bonus = hiddenAt('home-bonus', device);
        if (device === 'desktop') {
            const hero = hiddenAt('home-hero', device);
            if (promo && bonus)
                rules.push('[data-t31-group="home-side"]{display:none!important;}');
            if (hero && promo && bonus)
                rules.push('[data-t31-group="home-hero"]{display:none!important;}');
            else if (hero || (promo && bonus))
                rules.push('[data-t31-group="home-hero"]{grid-template-columns:minmax(0,1fr)!important;}');
        }
        else {
            const casino = hiddenAt('home-casino', device), sports = hiddenAt('home-sports', device);
            if (casino && sports)
                rules.push('[data-t31-group="home-mobile-entries"]{display:none!important;}');
            else if (casino || sports)
                rules.push('[data-t31-group="home-mobile-entries"]{grid-template-columns:minmax(0,1fr)!important;}');
        }
        const cards = ['footer-support', 'footer-app', 'footer-desktop'].filter(k => !hiddenAt(k, device)).length;
        if (!cards)
            rules.push('[data-t31-group="footer-cards"]{display:none!important;}');
        else if (cards < 3 && device === 'desktop')
            footerWide.push(`[data-t31-group="footer-cards"]{grid-template-columns:repeat(${cards},minmax(0,1fr))!important;}`);
    }
    return (variables ? `:root{${variables}}` : '') + all.join('') + (desktop.length ? `@media(min-width:768px){${desktop.join('')}}` : '') + (mobile.length ? `@media(max-width:767px){${mobile.join('')}}` : '') + (footerWide.length ? `@container t31-footer (min-width:960px){${footerWide.join('')}}` : '');
}
function decodeT31Section(raw) {
    if (!record(raw) || !record(raw.data) || raw.data.key !== 't31-react-settings' || typeof raw.data.html !== 'string')
        return undefined;
    return parseT31Settings(raw.data.html).settings;
}
/** Stable key for older bilingual integration UI that has not yet moved into locale JSON. */
function t31LiteralKey(zh, en) {
    let hash = 2166136261;
    for (const char of zh + '\u0000' + en) {
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    }
    return 'literal.' + (hash >>> 0).toString(16).padStart(8, '0');
}
function t31Literal(settings, lang, zh, en) {
    const key = t31LiteralKey(zh, en);
    return Object.hasOwn(settings.texts[lang], key) ? settings.texts[lang][key] : (lang === 'en' ? en : zh);
}
return exports;})();
    const t31Help = document.getElementById('t31ReactSettingsHelp');
    const t31Example = document.getElementById('t31SettingsExample');
    const t31Empty = JSON.stringify({texts:{zh:{},en:{}},images:{},sections:{},links:{}},null,2);
    let activeSection = document.querySelector('.layout-section-item.active')?.dataset.section || 'right-panel';
    /** @type {null | { getHtml: Function, getCss: Function, getJs: Function, setValues: Function, setHtml: Function, setCss: Function }} */
    let cmEditors = null;

    // These are the current Naga site-shell defaults. They are shown in the BO editor
    // when no custom section has been saved yet. CSS and JS intentionally stay empty,
    // so the frontend continues using assets/css/style.css and its existing shell logic.
    const CHECKIN_TEMPLATE = `<section class="naga-check-in" data-nci-root hidden aria-label="Check-in activity">
  <h2 data-nci="title">Check-in Activity</h2>
  <p data-nci="description"></p><p data-nci="dates"></p>
  <div class="nci-days" data-nci="days"></div>
  <template data-nci-day-template>
    <article class="nci-day"><strong data-nci-day="label"></strong><span data-nci-day="reward"></span><small data-nci-day="status"></small></article>
  </template>
  <p data-nci="progress" aria-live="polite"></p>
  <p data-nci="status" role="status" aria-live="polite"></p>
  <div class="nci-actions"><button type="button" data-nci="claim" hidden disabled>Check in</button><a data-nci="login" href="login.html" hidden>Log in</a><button type="button" data-nci="refresh">Refresh</button></div>
</section>`;
    const CHECKIN_CSS = `/* Check-in layout: editable independently for each placement. */
.naga-check-in{box-sizing:border-box;padding:16px;margin:0 0 16px;border:1px solid rgba(170,190,215,.3);border-radius:12px;background:rgba(20,39,65,.94);color:#f3f6fb;line-height:1.45;overflow-wrap:anywhere}
.naga-check-in h2{font-size:1.25rem;margin:0 0 8px;color:inherit}
.naga-check-in p{margin:8px 0;font-size:.9rem;white-space:pre-wrap}
.naga-check-in .nci-days{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:8px;margin:14px 0}
.naga-check-in .nci-day{display:flex;flex-direction:column;gap:6px;padding:12px;border:1px solid rgba(170,190,215,.28);border-radius:9px;background:rgba(255,255,255,.05);min-width:0}
.naga-check-in .nci-day strong{font-size:.95rem}.naga-check-in .nci-day span,.naga-check-in .nci-day small{font-size:.82rem;color:inherit}
.naga-check-in .nci-next{border-color:#e5bb62}.naga-check-in .nci-done{border-color:#71a88c;background:rgba(70,125,95,.18)}
.naga-check-in .nci-actions{display:flex;gap:10px;flex-wrap:wrap}.naga-check-in .nci-actions button,.naga-check-in .nci-actions a{font:inherit;border:1px solid rgba(255,255,255,.3);border-radius:7px;background:#e5bb62;color:#15243a;padding:9px 15px;text-decoration:none;cursor:pointer}.naga-check-in .nci-actions button:disabled{opacity:.5;cursor:default}.naga-check-in .nci-actions [data-nci="refresh"]{background:transparent;color:inherit}
@media(max-width:480px){.naga-check-in{padding:12px}.naga-check-in .nci-days{grid-template-columns:repeat(2,minmax(0,1fr))}.naga-check-in .nci-day{padding:9px}}
`;
    const CHECKIN_KEYS = new Set(["home-check-in", "promotion-check-in"]);
    const placementPanel=document.getElementById('checkInPlacementPanel');
    const placementDesktop=document.getElementById('checkInDesktopPlacement');
    const placementMobile=document.getElementById('checkInMobilePlacement');
    function syncCheckInPlacement(html){
        if(!placementPanel)return;
        const show=activeSection==='home-check-in';placementPanel.hidden=!show;placementPanel.style.display=show?'':'none';
        if(!show)return;
        const T=document.createElement('template');T.innerHTML=html||'';const root=T.content.querySelector('[data-nci-root]');
        for(const [select,attr] of [[placementDesktop,'data-nci-desktop'],[placementMobile,'data-nci-mobile']]){
            const value=root?.getAttribute(attr)||'above-categories';
            select.value=[...select.options].some(o=>o.value===value)?value:'above-categories';
        }
    }
    function setCheckInPlacement(select,attr){
        if(activeSection!=='home-check-in'||saveBtn.disabled||sectionSaving||sectionLoading)return;
        const T=document.createElement('template');T.innerHTML=readHtml();
        const roots=T.content.querySelectorAll('[data-nci-root]');
        if(roots.length!==1){setStatus('Load the Check-in template before setting a position.','error');return;}
        roots[0].setAttribute(attr,select.value);
        if(cmEditors)cmEditors.setHtml(T.innerHTML);else{htmlEditor.value=T.innerHTML;updateAllLineNumbers();htmlEditor.__boHistory?.recordDiscreteEdit();}
        setStatus('Display position changed. Save Section to publish.','');
    }
    placementDesktop?.addEventListener('change',()=>setCheckInPlacement(placementDesktop,'data-nci-desktop'));
    placementMobile?.addEventListener('change',()=>setCheckInPlacement(placementMobile,'data-nci-mobile'));
    const DEFAULT_SECTION_HTML = {
        'frontend-announcements': `<div class="naga-announcement-head">
  <div><h2 id="naga-announcement-title">Announcements</h2><small>Latest updates &amp; notifications</small></div>
  <button type="button" class="naga-announcement-close" aria-label="Close announcements">×</button>
</div>
<div data-announcement-slot="status"></div>
<div data-announcement-slot="list"></div>
<div data-announcement-slot="more"></div>`,
        'home-referral-panel': `<section class="tx-referral-card" aria-label="Referrer Bonus">
        <div class="tx-referral-heading"><img class="promo-img" src="assets/custom/images/referral.png" alt="Referrer Bonus" decoding="async" loading="eager"></div>
        <div class="action-grid">
          <button class="image-action-btn share-trigger" type="button"><img class="copy-image" src="assets/custom/images/share.png" alt="Share" decoding="async" loading="eager"></button>
          <a class="image-action-btn" href="downline.html"><img class="copy-image" src="assets/custom/images/downline.png" alt="Downline" decoding="async" loading="eager"></a>
          <button class="image-action-btn copy-trigger" type="button"><img class="copy-image" src="assets/custom/images/copylink.png" alt="Copy Link" decoding="async" loading="eager"></button>
        </div>
        <div class="dynamic-social-image-links" data-social-links hidden></div>
      </section>`,
        'live-transaction': `<section class="live-transaction-widget" data-live-transaction-widget hidden aria-live="polite">
  <div class="live-transaction-title"><span>LIVE TRANSACTION</span><b>LIVE <i></i></b></div>
  <div class="live-transaction-table">
    <div class="live-transaction-head"><span>DEPOSIT</span><span>WITHDRAW</span><span>PROVIDER</span></div>
    <div class="live-transaction-rows" data-live-transaction-rows></div>
  </div>
</section>`,
        'home-right-balance': `<div class="balance-box">
  <div class="balance-text">
    <p data-i18n="balance_label">Balance:</p>
    <h3 data-main-wallet-balance>&nbsp;</h3>
    <p><span data-i18n="minimum_deposit">Minimum Deposit:</span> <b data-min-deposit-display>&nbsp;</b></p>
    <p><span data-i18n="minimum_withdrawal">Minimum Withdrawal:</span> <b data-min-withdraw-display>&nbsp;</b></p>
  </div>
  <div class="money-btns">
    <button type="button" aria-label="Deposit" data-balance-nav="deposit.html"><img src="assets/custom/images/deposit.png" alt="DEPOSIT" decoding="async" loading="eager" fetchpriority="high"></button>
    <button type="button" aria-label="Withdraw" data-balance-nav="withdraw.html"><img src="assets/custom/images/withdraw.png" alt="WITHDRAW" decoding="async" loading="eager" fetchpriority="high"></button>
  </div>
</div>`,
        'frontend-header': `<div data-layout-section="home-header"></div>
<div class="logo-box mobile-style-logo">
  <img class="site-logo" src="assets/custom/images/logo.png" decoding="async" loading="eager" fetchpriority="high" alt="Logo">
</div>
<div class="top-header-actions">
  <div class="top-auth-actions">
    <a class="top-login-btn auth-image-link" href="login.html" aria-label="Login"><img class="header-auth-image header-login-image" src="assets/custom/images/login.png" alt="LOGIN" decoding="async" loading="eager"></a>
    <a class="top-register-btn auth-image-link" href="register.html" aria-label="Register"><img class="header-auth-image header-register-image" src="assets/custom/images/register.png" alt="REGISTER" decoding="async" loading="eager"></a>
  </div>
  <div class="top-member-actions">
    <a class="top-wallet-pill" href="deposit.html"><span data-main-wallet-balance>MYR 0.00</span></a>
    <button type="button" class="top-logout-btn" data-member-logout data-i18n="logout">Logout</button>
  </div>
</div>`,
        'home-mobile-before-category': `<section class="brand-mobile-account-panel" aria-label="Account shortcuts">
  <div class="brand-mobile-account-auth top-auth-actions">
    <a class="brand-mobile-auth-btn auth-image-link" href="login.html" aria-label="Sign In"><img class="header-auth-image header-login-image" src="assets/custom/images/login.png" alt="LOGIN" decoding="async" loading="eager"></a>
    <a class="brand-mobile-auth-btn auth-image-link" href="register.html" aria-label="Register"><img class="header-auth-image header-register-image" src="assets/custom/images/register.png" alt="REGISTER" decoding="async" loading="eager"></a>
  </div>
  <div class="brand-mobile-member top-member-actions">
    <span class="brand-mobile-balance-label">Balance</span>
    <strong data-main-wallet-balance>MYR 0.00</strong>
  </div>
  <div class="brand-mobile-account-actions">
    <a href="deposit.html" class="brand-mobile-account-action"><img src="assets/custom/images/deposit.png" alt="Deposit"><span>Deposit</span></a>
    <a href="withdraw.html" class="brand-mobile-account-action"><img src="assets/custom/images/withdraw.png" alt="Withdraw"><span>Withdraw</span></a>
    <button type="button" class="brand-mobile-account-action" data-refresh-main-wallet><img src="assets/custom/images/refresh.png" alt="Refresh"><span>Refresh</span></button>
  </div>
</section>`,
        'frontend-sidebar': `<div class="mobile-menu-head">
  <div class="mobile-avatar"><i class="fa-solid fa-user"></i></div>
  <div class="mobile-menu-auth">
    <a href="login.html" class="mobile-login-btn auth-image-link" aria-label="Login"><img class="sidebar-auth-image sidebar-login-image" src="assets/custom/images/login.png" alt="LOGIN" decoding="async" loading="eager"></a>
    <a href="register.html" class="mobile-register-btn auth-image-link" aria-label="Register"><img class="sidebar-auth-image sidebar-register-image" src="assets/custom/images/register.png" alt="REGISTER" decoding="async" loading="eager"></a>
  </div>
  <div class="mobile-menu-member">
    <div class="mobile-menu-wallet"><span data-main-wallet-balance>MYR 0.00</span></div>
  </div>
</div>
<div class="mobile-menu-list">
  <a href="index.html"><i class="fa-solid fa-house mobile-menu-icon" aria-hidden="true"></i><span data-i18n="side_home">Home</span><i class="fa-solid fa-chevron-right mobile-menu-arrow" aria-hidden="true"></i></a>
  <a href="downline.html"><i class="fa-solid fa-users mobile-menu-icon" aria-hidden="true"></i><span data-i18n="side_downline">Downline</span><i class="fa-solid fa-chevron-right mobile-menu-arrow" aria-hidden="true"></i></a>
  <a href="vip.html"><i class="fa-solid fa-crown mobile-menu-icon" aria-hidden="true"></i><span data-i18n="side_vip">VIP</span><i class="fa-solid fa-chevron-right mobile-menu-arrow" aria-hidden="true"></i></a>
  <a href="bonus.html"><i class="fa-solid fa-gift mobile-menu-icon" aria-hidden="true"></i><span data-i18n="side_bonus">Bonus</span><i class="fa-solid fa-chevron-right mobile-menu-arrow" aria-hidden="true"></i></a>
  <a href="spin.html"><i class="fa-solid fa-dharmachakra mobile-menu-icon" aria-hidden="true"></i><span data-i18n="side_spin">Spin</span><i class="fa-solid fa-chevron-right mobile-menu-arrow" aria-hidden="true"></i></a>
  <a href="policies.html"><i class="fa-solid fa-shield-halved mobile-menu-icon" aria-hidden="true"></i><span data-i18n="side_compliance_policy">Compliance Policy</span><i class="fa-solid fa-chevron-right mobile-menu-arrow" aria-hidden="true"></i></a>
  <a href="chat.html"><i class="fa-solid fa-headset mobile-menu-icon" aria-hidden="true"></i><span data-i18n="side_live_chat">Live Chat</span><i class="fa-solid fa-chevron-right mobile-menu-arrow" aria-hidden="true"></i></a>
  <button type="button" class="mobile-menu-list-logout" data-member-logout><i class="fa-solid fa-right-from-bracket mobile-menu-icon" aria-hidden="true"></i><span data-i18n="side_logout">Logout</span><i class="fa-solid fa-chevron-right mobile-menu-arrow" aria-hidden="true"></i></button>
</div>
<div class="mobile-menu-lang" id="sideLangBtn"><span>🌐 简体中文</span><span>CN ›</span></div>
<div class="mobile-menu-version"><span data-i18n="side_version">Version:</span> 1.1.0</div>`
    };

    const DEFAULT_SECTION_CSS = {
        'frontend-announcements': `dialog.naga-announcement-dialog {
  width: min(92vw, 520px); max-height: 85vh; max-height: 85dvh;
  box-sizing: border-box; overflow: auto; margin: auto; padding: 20px;
  border: 1px solid #28648a; border-radius: 16px;
  background: #0b2039; color: #e4f4ff; color-scheme: dark;
  box-shadow: 0 18px 60px #0009; font: 14px/1.5 system-ui, sans-serif;
}
dialog.naga-announcement-dialog::backdrop { background: #020817b8; }
.naga-announcement-dialog .naga-announcement-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding-bottom:12px; border-bottom:1px solid #28445e; }
.naga-announcement-dialog .naga-announcement-head h2 { margin:0; font-size:20px; color:#e4f4ff; }
.naga-announcement-dialog small { color:#91b0ca; }
.naga-announcement-dialog .naga-announcement-close { width:36px; height:36px; border:1px solid #34516d; border-radius:8px; background:#102c48; color:#e4f4ff; cursor:pointer; font-size:24px; }
.naga-announcement-dialog .naga-announcement-status { color:#b5cde2; text-align:center; margin:16px 0; }
.naga-announcement-dialog .naga-announcement-status:empty { display:none; }
.naga-announcement-dialog .naga-announcement-item { background:#102c48; border:1px solid #285579; border-radius:10px; padding:12px; margin:10px 0; overflow-wrap:anywhere; }
.naga-announcement-dialog .naga-announcement-item h3 { color:#8edfff; margin:0; }
.naga-announcement-dialog .naga-announcement-item p { color:#d3e4f3; white-space:pre-wrap; }
.naga-announcement-dialog .naga-announcement-item[data-unread] h3::before { color:#70d8ff; }
.naga-announcement-dialog .naga-announcement-more { color:#bdeaff; border:1px solid #39739a; border-radius:7px; background:#123d61; padding:7px 12px; }
@media(max-width:480px) { dialog.naga-announcement-dialog { padding:14px; } }
`,
        'home-referral-panel': `/* Referral card: BO-managed image assets and API-managed social links. */
.left-sidebar .tx-referral-card,.mobile-bottom-area .tx-referral-card{box-sizing:border-box;width:100%;padding:14px;border-radius:18px;background:linear-gradient(135deg,#edfaff,#c7e9fa);box-shadow:0 5px 18px #265c8420;display:flex;flex-direction:column;gap:10px;overflow:hidden}
.tx-referral-card .tx-referral-heading{width:100%;border-radius:13px;overflow:hidden;background:linear-gradient(110deg,#fff,#b9e5fc)}
.tx-referral-card .tx-referral-heading .promo-img{display:block!important;width:100%!important;height:auto!important;max-width:100%!important;margin:0!important;object-fit:contain!important;border:0!important}
.tx-referral-card .action-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important;width:100%!important;margin:0!important;padding:0!important}
.tx-referral-card .action-grid>.image-action-btn{box-sizing:border-box!important;min-width:0!important;width:100%!important;min-height:42px!important;height:auto!important;display:flex!important;align-items:center;justify-content:center;background:linear-gradient(#fff,#f4fbff)!important;border:1px solid #a9d7eb!important;border-radius:9px!important;box-shadow:0 2px 4px #164a6c1a!important;padding:5px!important}
.tx-referral-card .action-grid>.image-action-btn:nth-child(3){grid-column:1/-1}
.tx-referral-card .action-grid>.image-action-btn img{display:block!important;max-width:100%!important;width:auto!important;height:auto!important;max-height:34px!important;object-fit:contain!important;margin:auto!important}
.tx-referral-card .dynamic-social-image-links{display:flex!important;flex-direction:column!important;gap:8px!important;width:100%!important;margin:0!important;padding:0!important}
.tx-referral-card .dynamic-social-image-links[hidden]{display:none!important}
.tx-referral-card .tx-social-row{box-sizing:border-box;display:flex!important;align-items:center;gap:10px;width:100%!important;min-height:46px;padding:7px 12px;background:linear-gradient(#fff,#f8fcff);border:1px solid #a9d7eb;border-radius:9px;box-shadow:0 2px 4px #164a6c1a;text-decoration:none;color:#123d70;font-size:14px;font-weight:800}
.tx-referral-card .tx-social-icon{width:26px;height:26px;flex:0 0 26px;display:flex;align-items:center;justify-content:center}
.tx-referral-card .tx-social-icon img{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain}
.tx-referral-card .tx-social-title{flex:1;min-width:0;overflow-wrap:anywhere}
.tx-referral-card .tx-social-arrow{font-size:25px;font-weight:400;color:#1887c3;line-height:1}
`,
        'live-transaction': `.live-transaction-widget{width:100%;margin:12px 0 14px;font-family:Arial,sans-serif;color:#071f55;background:#f7f9fc;border-radius:7px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.12)}
.live-transaction-widget[hidden]{display:none!important}
.live-transaction-title{height:30px;display:flex;align-items:center;justify-content:space-between;padding:0 5px;background:#eef2f8;color:#0647aa;font-size:12px;font-weight:900;letter-spacing:.1px}
.live-transaction-title b{display:flex;align-items:center;gap:4px;background:#ed111b;color:#fff;border-radius:2px;padding:2px 5px;font-size:10px;line-height:1}
.live-transaction-title b i{width:7px;height:7px;border-radius:50%;background:#fff;display:inline-block;animation:liveTransactionPulse 1.1s ease-in-out infinite}
.live-transaction-table{border-top:1px solid #d7dde7}
.live-transaction-head,.live-transaction-row{display:grid;grid-template-columns:1.06fr 1.06fr .88fr;align-items:center}
.live-transaction-head{min-height:24px;background:#c91520;color:#fff;font-size:10px;font-weight:900;text-transform:uppercase}
.live-transaction-head span{padding:4px 5px;border-right:1px solid rgba(255,255,255,.5);min-width:0}
.live-transaction-head span:last-child{border-right:0}
.live-transaction-row{min-height:26px;font-size:10px;font-weight:800;background:#fff;transition:opacity .18s ease,transform .18s ease}
.live-transaction-row:nth-child(even){background:#e9edf3}
.live-transaction-row>span{display:flex;align-items:center;gap:4px;min-width:0;padding:4px 5px;white-space:nowrap;overflow:hidden}
.live-transaction-row .lt-user{overflow:hidden;text-overflow:ellipsis;color:#0647aa;min-width:0}
.live-transaction-row .lt-amount{flex:0 0 auto}
.live-transaction-row .lt-deposit-amount,.live-transaction-row .lt-withdraw-amount{color:#e31520}
.live-transaction-row .lt-provider{display:block;overflow:hidden;text-overflow:ellipsis;color:#0647aa;text-transform:uppercase}
.live-transaction-empty{padding:14px 8px;text-align:center;font-size:10px;font-weight:800;color:#6b7280;background:#fff}
@keyframes liveTransactionPulse{0%,100%{opacity:1}50%{opacity:.25}}
@media (prefers-reduced-motion:reduce){.live-transaction-title b i{animation:none}}
@media(max-width:900px){.mobile-bottom-area .live-transaction-widget{margin:12px 0}.left-sidebar .live-transaction-widget{display:none!important}}`,
        'home-mobile-before-category': `/* Mobile only. The frontend slot is hidden on desktop and stays empty for other brands. */
.brand-mobile-account-panel {
  margin: 10px 10px 14px;
  padding: 14px 16px;
  border: 1px solid rgba(151, 117, 255, .35);
  border-radius: 20px;
  background: rgba(13, 13, 18, .94);
  box-shadow: 0 0 18px rgba(116, 82, 220, .18);
}
.brand-mobile-account-auth,
.brand-mobile-member { display: flex; gap: 12px; align-items: center; }
.brand-mobile-account-auth > a { flex: 1; min-width: 0; }
.brand-mobile-account-auth img { display: block; width: 100%; height: 40px; object-fit: contain; }
.brand-mobile-member { justify-content: space-between; min-height: 40px; }
.brand-mobile-balance-label { opacity: .75; }
.brand-mobile-account-actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid rgba(255,255,255,.08);
}
.brand-mobile-account-action {
  min-width: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-decoration: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font: inherit;
  cursor: pointer;
}
.brand-mobile-account-action img { width: 100%; max-width: 108px; height: 34px; object-fit: contain; }
.brand-mobile-account-action span { font-size: 12px; }
@media (min-width: 768px) {
  .home-mobile-before-category-slot { display: none !important; }
}`
    };

    function upgradeAuthButtonsToImages(sectionKey, html) {
        if (!html || (sectionKey !== 'frontend-header' && sectionKey !== 'frontend-sidebar')) {
            return { html: html || '', upgraded: false };
        }

        let upgradedHtml = html;
        const replacements = sectionKey === 'frontend-header'
            ? [
                {
                    pattern: /<a\b([^>]*\bclass=["'][^"']*\btop-login-btn\b[^"']*["'][^>]*)>[\s\S]*?<\/a>/i,
                    render: (attrs) => `<a${attrs} aria-label="Login"><img class="header-auth-image header-login-image" src="assets/custom/images/login.png" alt="LOGIN" decoding="async" loading="eager"></a>`
                },
                {
                    pattern: /<a\b([^>]*\bclass=["'][^"']*\btop-register-btn\b[^"']*["'][^>]*)>[\s\S]*?<\/a>/i,
                    render: (attrs) => `<a${attrs} aria-label="Register"><img class="header-auth-image header-register-image" src="assets/custom/images/register.png" alt="REGISTER" decoding="async" loading="eager"></a>`
                }
            ]
            : [
                {
                    pattern: /<a\b([^>]*\bclass=["'][^"']*\bmobile-login-btn\b[^"']*["'][^>]*)>[\s\S]*?<\/a>/i,
                    render: (attrs) => `<a${attrs} aria-label="Login"><img class="sidebar-auth-image sidebar-login-image" src="assets/custom/images/login.png" alt="LOGIN" decoding="async" loading="eager"></a>`
                },
                {
                    pattern: /<a\b([^>]*\bclass=["'][^"']*\bmobile-register-btn\b[^"']*["'][^>]*)>[\s\S]*?<\/a>/i,
                    render: (attrs) => `<a${attrs} aria-label="Register"><img class="sidebar-auth-image sidebar-register-image" src="assets/custom/images/register.png" alt="REGISTER" decoding="async" loading="eager"></a>`
                }
            ];

        replacements.forEach(({ pattern, render }) => {
            upgradedHtml = upgradedHtml.replace(pattern, (match, attrs) => {
                let cleanAttrs = attrs
                    .replace(/\saria-label=["'][^"']*["']/ig, '')
                    .replace(/\sauth-image-link\b/ig, '');
                if (/\bclass=["']/.test(cleanAttrs) && !/\bauth-image-link\b/.test(cleanAttrs)) {
                    cleanAttrs = cleanAttrs.replace(/\bclass=(["'])([^"']*)\1/i, (m, quote, classes) => `class=${quote}${classes} auth-image-link${quote}`);
                }
                return render(cleanAttrs);
            });
        });

        return { html: upgradedHtml, upgraded: upgradedHtml !== html };
    }

    function ensureAuthFeedbackMarkup(sectionKey, html) {
        if (!html || (sectionKey !== 'login-page' && sectionKey !== 'register-page')) {
            return html || '';
        }

        let result = html;
        const forms = [
            {
                formId: 'loginForm',
                messageId: 'loginMessage',
                errorId: 'loginError',
                statusId: 'loginStatus',
                label: 'Login message'
            },
            {
                formId: 'registerForm',
                messageId: 'registerMessage',
                errorId: 'registerError',
                statusId: 'registerStatus',
                label: 'Register message'
            }
        ];

        forms.forEach((item) => {
            const formPattern = new RegExp(`(<form\\b[^>]*\\bid=[\"']${item.formId}[\"'][^>]*>)([\\s\\S]*?)(</form>)`, 'i');
            const match = result.match(formPattern);
            if (!match) return;

            let body = match[2];
            const requiredIds = [item.messageId, item.errorId, item.statusId];
            const missing = requiredIds.filter((id) => !new RegExp(`\\bid=[\"']${id}[\"']`, 'i').test(body));
            if (!missing.length) return;

            const feedback = missing.map((id) => {
                const extraClass = id.endsWith('Error') ? ' auth-error-message' : '';
                return '\n      <div id="' + id + '" class="auth-form-message' + extraClass + '" role="alert" aria-live="polite" aria-label="' + item.label + '"></div>';
            }).join('');

            body += feedback + '\n    ';
            result = result.replace(formPattern, match[1] + body + match[3]);
        });

        return result;
    }

    function ensureAuthFeedbackCss(sectionKey, css) {
        if (sectionKey !== 'login-page' && sectionKey !== 'register-page') return css || '';
        const current = css || '';
        if (current.includes('/* auth feedback compatibility */')) return current;
        return current + `

/* auth feedback compatibility */
.auth-form-message:empty { display: none; }
.auth-form-message { margin-top: 10px; font-size: 13px; line-height: 1.4; }
.auth-error-message, .auth-form-message.error { color: #dc2626; }
.auth-form-message.success { color: #16a34a; }
`;
    }

    function withSectionDefaults(sectionKey, data) {
        const normalized = {
            html: data?.html || '',
            css: data?.css || '',
            js: data?.js || ''
        };
        if (sectionKey === 't31-react-settings') {
            normalized.html = normalized.html.trim() || t31Empty;
            return normalized;
        }
        if (sectionKey === 'animation-custom-effects' && !normalized.css.trim() && !normalized.js.trim()) {
            normalized.css = `/* Example custom effect.
   1) Rename ROBOT_HOVER here and in Animation Effect.
   2) --naga-custom-animation lets the managed engine override existing category animations safely. */
.naga-custom-effect-robot_hover {
  --naga-custom-animation: titanRobotHover 2.2s ease-in-out infinite;
}

@keyframes titanRobotHover {
  0%, 100% { transform: translate3d(0, 0, 0); }
  50% { transform: translate3d(0, -7px, 0); }
}`;
            normalized.js = `/* Optional. CSS-only effects do not need JS.
   Register only when your effect needs setup/cleanup or an explicit animation value. */
// window.NAGA_ANIMATION_EFFECTS.register('ROBOT_HOVER', {
//   className: 'naga-custom-effect-robot_hover',
//   animation: 'titanRobotHover 2.2s ease-in-out infinite'
// });`;
            normalized.usingAnimationTemplate = true;
        }
        if (CHECKIN_KEYS.has(sectionKey) && !normalized.html.trim()) {
            normalized.html = CHECKIN_TEMPLATE;
            if (!normalized.css.trim()) normalized.css = CHECKIN_CSS;
            normalized.usingCheckinTemplate = true;
            return normalized;
        }
        if (DEFAULT_SECTION_HTML[sectionKey] && !normalized.html.trim()) {
            normalized.html = DEFAULT_SECTION_HTML[sectionKey];
            normalized.usingDefaultHtml = true;
            if (DEFAULT_SECTION_CSS[sectionKey] && !normalized.css.trim()) {
                normalized.css = DEFAULT_SECTION_CSS[sectionKey];
                normalized.usingDefaultCss = true;
            }
            return normalized;
        }

        const upgraded = upgradeAuthButtonsToImages(sectionKey, normalized.html);
        normalized.html = ensureAuthFeedbackMarkup(sectionKey, upgraded.html);
        normalized.css = ensureAuthFeedbackCss(sectionKey, normalized.css);
        normalized.upgradedAuthImages = upgraded.upgraded;
        return normalized;
    }

    function setStatus(message, type) {
        if (!statusBox) return;
        statusBox.textContent = message || '';
        statusBox.className = 'custom-status' + (type ? ' ' + type : '');
    }

    function updateEditorMode() {
        if(placementPanel){const show=activeSection==='home-check-in';placementPanel.hidden=!show;placementPanel.style.display=show?'':'none';}
        if (hideCheckInBtn) { const visible = CHECKIN_KEYS.has(activeSection); hideCheckInBtn.hidden = !visible; hideCheckInBtn.style.display = visible ? '' : 'none'; }
        const isCssStyling = activeSection === 'home' || activeSection === 't1-react-global';
        const isAnimationCustom = activeSection === 'animation-custom-effects';
        const isT31Settings = activeSection === 't31-react-settings';
        if (t31Help) t31Help.hidden = !isT31Settings;
        const htmlLabel = htmlPane?.querySelector('label');
        if (htmlLabel) htmlLabel.textContent = isT31Settings ? 'T31 React configuration (JSON)' : 'HTML';

        // Custom animation effects are CSS/JS only. HTML stays untouched so this
        // editor cannot accidentally replace any current Naga layout structure.
        if(htmlPane){if(isCssStyling||isAnimationCustom)htmlPane.style.setProperty('display','none','important');else htmlPane.style.removeProperty('display');}
        if(jsPane){if(isCssStyling||isT31Settings)jsPane.style.setProperty('display','none','important');else jsPane.style.removeProperty('display');}
        if(cssPane){if(isT31Settings)cssPane.style.setProperty('display','none','important');else cssPane.style.removeProperty('display');}

        if (codeGrid) {
            codeGrid.style.gridTemplateColumns = (isCssStyling || isT31Settings)
                ? 'minmax(0, 1fr)'
                : isAnimationCustom
                    ? 'repeat(2, minmax(0, 1fr))'
                    : 'repeat(3, minmax(0, 1fr))';
        }

        // Scope the scroll and code-editor visibility fix to T31 only. Existing BO CSS uses !important.
        const main=t31Help?.closest('.layout-editor-main');
        if(isT31Settings){
            if(main)main.style.setProperty('overflow-y','auto','important');
            if(codeGrid){codeGrid.style.setProperty('display',t31View==='advanced'?'grid':'none','important');codeGrid.style.setProperty('grid-template-columns','minmax(0,1fr)','important');codeGrid.style.setProperty('flex','0 0 auto','important');codeGrid.style.setProperty('min-height','280px','important');}
            if(cssPane)cssPane.style.setProperty('display','none','important');
            if(jsPane)jsPane.style.setProperty('display','none','important');
        }else{
            if(main)main.style.removeProperty('overflow-y');
            if(codeGrid){codeGrid.style.removeProperty('display');codeGrid.style.removeProperty('flex');codeGrid.style.removeProperty('min-height');}
        }
        const cssLabel = cssPane?.querySelector('label');
        const jsLabel = jsPane?.querySelector('label');
        if (cssLabel && activeSection === 't1-react-global') cssLabel.innerHTML = 'T1 React CSS <small class="text-muted">(React pages only. TitanX7 legacy HTML is unaffected.)</small>';
        if (cssLabel && activeSection !== 't1-react-global') cssLabel.innerHTML = isAnimationCustom
            ? 'Custom Animation CSS <small class="text-muted">(Use the same effect name configured in Animation Effect)</small>'
            : 'CSS <small class="text-muted">(Applies to the selected merchant and section)</small>';
        if (jsLabel) jsLabel.innerHTML = isAnimationCustom
            ? 'Custom Animation JS <small class="text-muted">(Optional. Avoid per-card timers; use NAGA_ANIMATION_EFFECTS.register)</small>'
            : 'JS';
    }

    function updateHeader(button) {
        const label = button ? button.textContent.trim() : activeSection;
        if (currentName) currentName.textContent = label;
        if (currentKey) currentKey.textContent = activeSection;
        updateEditorMode();
    }

    function escapeHtml(value) {
        return String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    function highlightHtml(value) {
        let html = escapeHtml(value);
        html = html.replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="code-token comment">$1</span>');
        html = html.replace(/(&lt;\/?)([a-zA-Z][\w:-]*)([^&]*?)(\/?&gt;)/g, (match, open, tag, attrs, close) => {
            const coloredAttrs = attrs.replace(/([\w:-]+)(=)("[^"]*"|'[^']*')/g, '<span class="code-token attr">$1</span><span class="code-token operator">$2</span><span class="code-token string">$3</span>');
            return '<span class="code-token tag">' + open + tag + '</span>' + coloredAttrs + '<span class="code-token tag">' + close + '</span>';
        });
        return html;
    }

    function highlightCss(value) {
        let html = escapeHtml(value);
        html = html.replace(/(\/\*[\s\S]*?\*\/)/g, '<span class="code-token comment">$1</span>');
        html = html.replace(/([^{}]+)(\{)/g, '<span class="code-token selector">$1</span><span class="code-token operator">$2</span>');
        html = html.replace(/([\w-]+)(\s*:)/g, '<span class="code-token property">$1</span><span class="code-token operator">$2</span>');
        html = html.replace(/(:\s*)([^;{}]+)(;?)/g, '$1<span class="code-token value">$2</span><span class="code-token operator">$3</span>');
        html = html.replace(/([{}])/g, '<span class="code-token operator">$1</span>');
        return html;
    }

    function highlightJs(value) {
        let html = escapeHtml(value);
        html = html.replace(/(\/\/.*?$)/gm, '<span class="code-token comment">$1</span>');
        html = html.replace(/(\/\*[\s\S]*?\*\/)/g, '<span class="code-token comment">$1</span>');
        html = html.replace(/(`[^`]*`|"[^"\n]*"|'[^'\n]*')/g, '<span class="code-token string">$1</span>');
        html = html.replace(/\b(const|let|var|function|return|if|else|for|while|switch|case|break|continue|try|catch|finally|new|class|extends|async|await|true|false|null|undefined|document|window)\b/g, '<span class="code-token keyword">$1</span>');
        html = html.replace(/\b([a-zA-Z_$][\w$]*)(?=\s*\()/g, '<span class="code-token function">$1</span>');
        html = html.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="code-token number">$1</span>');
        return html;
    }

    function updateHighlight(editor) {
        if (!editor) return;
        const wrap = editor.closest('.layout-code-input-wrap');
        const code = wrap?.querySelector('.layout-code-highlight code');
        const lang = editor.closest('.layout-code-editor')?.dataset.editorLang || '';
        if (!code) return;

        let highlighted = escapeHtml(editor.value || '');
        if (lang === 'html') highlighted = highlightHtml(editor.value);
        if (lang === 'css') highlighted = highlightCss(editor.value);
        if (lang === 'js') highlighted = highlightJs(editor.value);

        code.innerHTML = highlighted || ' ';
        const pre = code.closest('.layout-code-highlight');
        if (pre) {
            pre.scrollTop = editor.scrollTop;
            pre.scrollLeft = editor.scrollLeft;
        }
    }

    function updateCodeEditor(editor) {
        if (!editor) return;
        const lineBox = document.querySelector('[data-line-for="' + editor.id + '"]');
        const lineCount = Math.max(1, (editor.value.match(/\n/g) || []).length + 1);
        if (lineBox) {
            lineBox.textContent = Array.from({ length: lineCount }, (_, index) => index + 1).join('\n');
            lineBox.scrollTop = editor.scrollTop;
        }
        updateHighlight(editor);
    }

    /**
     * Manual undo/redo stack for the plain-<textarea> fallback editors (used when CodeMirror 6
     * fails to load). Native browser undo breaks the moment code assigns `.value` directly
     * (Tab indent, section load, save-time sanitization), so Ctrl+Z / Ctrl+Shift+Z get their
     * own history instead of depending on it.
     */
    function attachTextareaHistory(editor) {
        const MAX_ENTRIES = 200;
        const COALESCE_MS = 450;
        let stack = [{ value: editor.value, start: editor.selectionStart, end: editor.selectionEnd }];
        let index = 0;
        let pendingTimer = null;

        function snapshotNow() {
            const entry = { value: editor.value, start: editor.selectionStart, end: editor.selectionEnd };
            if (stack[index] && stack[index].value === entry.value) return;
            stack = stack.slice(0, index + 1);
            stack.push(entry);
            if (stack.length > MAX_ENTRIES) stack.shift();
            index = stack.length - 1;
        }

        function scheduleSnapshot() {
            if (pendingTimer) clearTimeout(pendingTimer);
            pendingTimer = setTimeout(() => {
                pendingTimer = null;
                snapshotNow();
            }, COALESCE_MS);
        }

        function flushPending() {
            if (!pendingTimer) return;
            clearTimeout(pendingTimer);
            pendingTimer = null;
            snapshotNow();
        }

        function apply(entry) {
            editor.value = entry.value;
            try { editor.setSelectionRange(entry.start, entry.end); } catch (err) {
                editor.selectionStart = editor.selectionEnd = entry.start;
            }
            updateCodeEditor(editor);
        }

        function undoNow() {
            flushPending();
            if (index <= 0) return;
            index -= 1;
            apply(stack[index]);
        }

        function redoNow() {
            flushPending();
            if (index >= stack.length - 1) return;
            index += 1;
            apply(stack[index]);
        }

        editor.__boHistory = {
            /** Call right after a discrete programmatic edit (e.g. Tab indent) so it becomes its own step. */
            recordDiscreteEdit: () => { flushPending(); snapshotNow(); },
            /** Call after loading new content (section switch) so undo can't cross document boundaries. */
            reset: () => {
                if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
                stack = [{ value: editor.value, start: editor.selectionStart, end: editor.selectionEnd }];
                index = 0;
            },
            undo: undoNow,
            redo: redoNow,
        };

        editor.addEventListener('input', scheduleSnapshot);
        editor.addEventListener('keydown', (event) => {
            const mod = event.ctrlKey || event.metaKey;
            if (!mod || event.key.toLowerCase() !== 'z') return;
            event.preventDefault();
            if (event.shiftKey) redoNow();
            else undoNow();
        });
    }

    function bindLineNumbers(editor) {
        if (!editor) return;
        attachTextareaHistory(editor);
        ['input', 'change', 'keyup'].forEach((eventName) => {
            editor.addEventListener(eventName, () => updateCodeEditor(editor));
        });
        editor.addEventListener('keydown', (event) => {
            if (event.key !== 'Tab') return;
            event.preventDefault();
            const startPos = editor.selectionStart;
            const endPos = editor.selectionEnd;
            editor.value = editor.value.substring(0, startPos) + '  ' + editor.value.substring(endPos);
            editor.selectionStart = editor.selectionEnd = startPos + 2;
            updateCodeEditor(editor);
            editor.__boHistory?.recordDiscreteEdit();
        });
        editor.addEventListener('scroll', () => {
            const lineBox = document.querySelector('[data-line-for="' + editor.id + '"]');
            if (lineBox) lineBox.scrollTop = editor.scrollTop;
            const pre = editor.closest('.layout-code-input-wrap')?.querySelector('.layout-code-highlight');
            if (pre) {
                pre.scrollTop = editor.scrollTop;
                pre.scrollLeft = editor.scrollLeft;
            }
        });
        updateCodeEditor(editor);
    }

    function updateAllLineNumbers() {
        [htmlEditor, cssEditor, jsEditor].forEach(updateCodeEditor);
    }

    function readHtml() {
        return cmEditors ? cmEditors.getHtml() : (htmlEditor.value || '');
    }
    function readCss() {
        return cmEditors ? cmEditors.getCss() : (cssEditor.value || '');
    }
    function readJs() {
        return cmEditors ? cmEditors.getJs() : (jsEditor.value || '');
    }

    function setEditors(data) {
        const html = data?.html || '';
        syncCheckInPlacement(html);
        const css = data?.css || '';
        const js = data?.js || '';
        if (cmEditors) {
            cmEditors.setValues({ html: html, css: css, js: js });
            return;
        }
        htmlEditor.value = html;
        cssEditor.value = css;
        jsEditor.value = js;
        updateAllLineNumbers();
        // New document loaded (section switch/reload): undo must not reach into the
        // previously edited section's content.
        [htmlEditor, cssEditor, jsEditor].forEach((editor) => editor.__boHistory?.reset());
    }

    let sectionRequestSequence = 0;
    let sectionLoading = false;
    let sectionSaving = false;
    let loadedSectionKey = null;
    let loadedBrandId = null;
    function editorBrandId() { return brandScopedHeaders({})['X-Brand-Id']; }
    function scopeAllows(key) { return !scopePanel || (scopeReady && catalog?.canEdit(scopeBrand,scopeTemplate,key)); }
    function scopeQuery(id) { return scopePanel ? '&editorBrandId='+encodeURIComponent(id) : ''; }
    function assertResponseBrand(res, id) {
        if (scopePanel && res.headers.get('X-Brand-Id') !== String(id)) throw new Error('Server brand scope mismatch. No editor data accepted.');
    }
    function snapshotDraft(){return JSON.stringify([readHtml(),readCss(),readJs()]);}
    function allowSwitch(){return !sectionSaving&&!mediaBusy&&(!cleanDraft||snapshotDraft()===cleanDraft||window.confirm('Discard unsaved changes for this merchant / section?'));}
    function option(select,value,label){const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o);}
    function scopeDescribe(){
        if(!scopePanel)return;
        const b=scopeBrand,t=catalog?.byId(scopeTemplate),p=catalog?.placement(scopeTemplate,activeSection);
        scopeSummary.textContent=b?`${t?.label||'Unverified'} · ${b.name||b.code} · ${b.code||''} · Brand ID ${b.id} · ${b.primaryDomain||'No domain'} · ${Number(b.status)===1?'Active':'Disabled'} | FE root: ${b.frontendRoot||'Not configured'}`:(t?`${t.label} · Reference: ${t.reference||'Use assigned merchant domain'} · Select an assigned merchant.`:'Select a template and an assigned merchant. No files will be saved until the scope is verified.');
        scopeLocation.textContent=p&&b?`Frontend: ${p[0]} — ${p[1]} | Merchant: ${catalog.publicPage(b,scopeTemplate,activeSection)}${t?.kind==='react'||activeSection==='react-ranking-content'?' | API contract only; verify this deployed React consumer.':''}`:'';
        if(scopeStorage)scopeStorage.textContent=b&&p?`Storage: customBasePath/${b.id==='1'?'':'brands/'+b.id+'/'}sections/${activeSection}.{html,css,js}`:'';
    }
    function refreshScopeControls(){if(!scopePanel)return;templateSelect.disabled=!scopeReady||!scopePlatform||sectionSaving||mediaBusy;merchantSelect.disabled=!scopeReady||!scopePlatform||sectionSaving||mediaBusy;reloadBtn.disabled=!scopeAllows(activeSection)||sectionSaving||mediaBusy;}
    function invalidateScope(){++sectionRequestSequence;sectionLoading=false;loadedSectionKey=null;loadedBrandId=null;cleanDraft=null;setEditors({});}
    function renderScopeSections(){
        invalidateScope();
        const keys=scopeBrand?catalog.keys(scopeTemplate):[];
        sectionBtns.forEach(btn=>{const visible=keys.includes(btn.dataset.section);btn.hidden=!visible;if(visible)btn.style.removeProperty('display');else btn.style.setProperty('display','none','important');btn.classList.remove('active');});
        const next=Array.from(sectionBtns).find(b=>keys.includes(b.dataset.section));
        activeSection=next?.dataset.section||'';if(next)next.classList.add('active');updateHeader(next);scopeDescribe();refreshSectionSaveState();refreshMediaManager();
        if(scopeAllows(activeSection))return loadSection(activeSection);
        setStatus(scopeBrand?'This template/merchant has no verified editable sections or is disabled.':(scopePlatform?'Select an assigned merchant first.':'No assigned merchant.'),'error');
    }
    function fillMerchants(preferred){
        merchantSelect.replaceChildren();option(merchantSelect,'','Select merchant');
        const rows=catalog.matchingBrands(scopeBrands,scopeTemplate);
        rows.forEach(b=>option(merchantSelect,b.id,`${b.name||b.code} (${b.code||'Brand'}) · ${b.primaryDomain||'No domain'} · #${b.id}${Number(b.status)!==1?' [Disabled]':''}`));
        scopeBrand=rows.find(b=>b.id===preferred)||(!scopePlatform&&rows.length===1?rows[0]:null);
        merchantSelect.value=scopeBrand?.id||'';
    }
    async function initScope(){
        if(!scopePanel)return true;
        saveBtn.disabled=true;reloadBtn.disabled=true;
        try{
            if(!catalog||!window.BO_BRAND?.context)throw new Error('Layout scope module unavailable. Reload the page.');
            const response=await BO_BRAND.context(true),d=response?.data;
            if(!d||response.status==='error')throw new Error('Authorized brand context unavailable.');
            const resolved=catalog.editorScope(d,window.BO_AUTH?.user?.()||{},mainScope);
            scopePlatform=resolved.selectable;
            scopeBrands=resolved.brands;
            scopeBrand=resolved.brand;
            scopeTemplate=resolved.template;
            scopePanel.style.setProperty('display',scopePlatform?'block':'none','important');
            if(scopeSelectors)scopeSelectors.style.display=scopePlatform?'':'none';
            // Merchant editors are fixed to the assigned brand and its primary template.
            // Only MAIN/ROOT can choose another template or merchant (including T1 React).
            if(scopePlatform){
                templateSelect.replaceChildren();option(templateSelect,'','Select website template');
                catalog.templates.forEach(t=>option(templateSelect,t.id,`${t.label} · ${catalog.matchingBrands(scopeBrands,t.id).length} merchant(s)`));
                templateSelect.value=scopeTemplate;fillMerchants(scopeBrand?.id);
                templateSelect.addEventListener('change',()=>{if(!scopePlatform||!scopeReady||!allowSwitch()){templateSelect.value=scopeTemplate;return;}const old=scopeBrand?.id;scopeTemplate=templateSelect.value;fillMerchants(old);void renderScopeSections();});
                merchantSelect.addEventListener('change',()=>{if(!scopePlatform||!scopeReady||!allowSwitch()){merchantSelect.value=scopeBrand?.id||'';return;}scopeBrand=catalog.matchingBrands(scopeBrands,scopeTemplate).find(b=>b.id===merchantSelect.value)||null;void renderScopeSections();});
            }
            scopeReady=true;
            await renderScopeSections();return false;
        }catch(err){scopeReady=false;scopePlatform=false;scopeBrand=null;scopePanel.style.setProperty('display','none','important');if(scopeSelectors)scopeSelectors.style.display='none';invalidateScope();refreshSectionSaveState();scopeSummary.textContent=err.message;setStatus(err.message,'error');return false;}
    }
    function refreshSectionSaveState() {
        refreshScopeControls();
        saveBtn.disabled = !scopeAllows(activeSection) || sectionLoading || sectionSaving || (activeSection === 't31-react-settings' && mediaBusy) || loadedSectionKey !== activeSection || loadedBrandId !== editorBrandId() || (activeSection === 't31-react-settings' && String(editorBrandId()) !== '28');
        if(hideCheckInBtn)hideCheckInBtn.disabled=saveBtn.disabled||!CHECKIN_KEYS.has(activeSection);
        if(placementDesktop){placementDesktop.disabled=saveBtn.disabled;placementMobile.disabled=saveBtn.disabled;}
    }

    // T31 visual editor: the JSON editor is the single draft source of truth.
    // Upload writes a new immutable asset; only Save Section publishes its reference.
    const mediaPanel = document.getElementById('t31MediaManager');
    const mediaCards = document.getElementById('t31MediaCards');
    const mediaStatus = document.getElementById('t31MediaStatus');
    const mediaSearch = document.getElementById('t31MediaSearch');
    const mediaGroup = document.getElementById('t31MediaGroup');
    const mediaPrev = document.getElementById('t31MediaPrev');
    const mediaNext = document.getElementById('t31MediaNext');
    const mediaPageLabel = document.getElementById('t31MediaPage');
    const mediaReload = document.getElementById('t31MediaReload');
    let mediaReference = null;
    let mediaReferencePromise = null;
    let mediaPage = 0;
    let mediaBusy = false;
    const MEDIA_PAGE_SIZE = 12;
    // V4: the snapshot is independent of the draft and belongs to the loaded T31 section only.
    let t31SavedSettings=null;
    let t31SaveError='';
    let t31LastSave=null;
    let t31View='images';
    const t31PageFilter=document.getElementById('t31PageFilter');
    const t31Summary=document.getElementById('t31DraftSummary');
    const t31ModuleCards=document.getElementById('t31ModuleCards');
    const t31Groups={home:['Home / 首页','/'],footer:['Footer / 页脚','/'],auth:['Login & Register / 登录注册','/login'],casino:['Casino & Games / 游戏','/casino'],sports:['Sports / 体育','/sports'],promotion:['Promotion & Bonus / 优惠奖金','/promotion'],vip:['VIP / 贵宾','/vip'],rewards:['Rewards & Referral / 奖励推荐','/refer-earn'],member:['Account & Wallet / 会员钱包','/user'],cms:['Static Pages / 静态页面','/about-us'],shared:['Global & Shared / 全局公共','/'],other:['Other / 未归类','']};
    function t31RouteGroup(route){
        if(route==='/')return 'home';
        if(/^\/(?:login|register|forgot|verify|update-password)$/.test(route))return 'auth';
        if(/^\/(?:casino|group|game-list|providers)(?:\/|$)/.test(route))return 'casino';
        if(/^\/sports/.test(route))return 'sports';
        if(/^\/(?:promotion|bonus)(?:\/|$)/.test(route))return 'promotion';
        if(route==='/vip')return 'vip';
        if(/^\/(?:refer-earn|reward|mission|freeSpin|jackpot)/.test(route))return 'rewards';
        if(/^\/(?:account|user|wallet|deposit|withdraw|kyc|edit-avater|bets|preferences|security|sessions|notifications|chip-currency|blacklist)/.test(route))return 'member';
        if(/^\/(?:about-us|contact-us|faq|tnc|terms-and-conditions|privacy-policy|affiliate|announcement|blog|event|matches|reviews|tournament|site-map|t1)(?:\/|$)/.test(route))return 'cms';
        return 'other';
    }
    function t31KnownRoutes(){return new Set((mediaReference?.routeInventory||[]).map(x=>x.route));}
    function t31Position(key,kind){
        const sources=(kind==='image'?mediaReference?.imagePages?.[key]:kind==='text'?mediaReference?.textPages?.[key]:[])||[];
        const known=t31KnownRoutes(),routes=sources.filter(x=>known.has(x));
        const addRoute=r=>{if(known.has(r)&&!routes.includes(r))routes.push(r);};
        if(key.startsWith('slot:cms-')&&key.endsWith('-hero'))addRoute('/'+key.slice(9,-5));
        if(key.startsWith('slot:home-')||kind==='section'&&key.startsWith('home-'))addRoute('/');
        const groups=new Set(routes.map(t31RouteGroup));
        const k=key.toLowerCase(), joined=sources.join(' ').toLowerCase();
        if(/(?:slot:)?footer-|^base\.footer\.|\/assets\/footer\/|fox-support|bonus-gift|sitefooter|buypromo/.test(k+' '+joined))groups.add('footer');
        if(/^slot:home-|^home-|^browse\.home\.|\/assets\/home\/|app\/page\.tsx/.test(k+' '+joined)&&!groups.has('footer'))groups.add('home');
        if(/^auth\.|^slot:header-(?:login|register)|\/assets\/auth\/|components\/auth\//.test(k+' '+joined))groups.add('auth');
        if(/^cms\.|^slot:cms-/.test(k))groups.add('cms');
        if(/^promotion\.|^bonus\.|\/assets\/(?:promotion|bonus)\//.test(k))groups.add('promotion');
        if(/^vip\.|\/assets\/vip\//.test(k))groups.add('vip');
        if(/^sports|\/assets\/sports\//.test(k))groups.add('sports');
        if(/^browse\.(?!home\.)|\/assets\/casino\//.test(k))groups.add('casino');
        if(/^member\.|\/assets\/(?:avatar|empty)\//.test(k))groups.add('member');
        if(/^jackpot\.|^refer|^reward|^mission|^freeSpin|\/assets\/(?:freespin|refer|jackpot)\//i.test(key))groups.add('rewards');
        if(/^base\.(?!footer\.)|^slot:(?:site-bg|favicon|support-fab|download-bar)|^download-bar$|^icon:|components\/layout\//.test(k+' '+joined)&&!groups.has('footer'))groups.add('shared');
        if(!groups.size)groups.add('other');
        return {sources,routes,groups:[...groups]};
    }
    function t31MatchesPage(key,kind){
        const filter=t31PageFilter?.value||'all';if(filter==='all')return true;
        const pos=t31Position(key,kind);return filter.startsWith('route:')?pos.routes.includes(filter.slice(6)):pos.groups.includes(filter);
    }
    function t31PopulatePages(){
        if(!t31PageFilter||!mediaReference||t31PageFilter.dataset.ready)return;
        for(const [k,[label]] of Object.entries(t31Groups)){const o=mediaNode('option',label);o.value=k;t31PageFilter.append(o);}
        const opt=mediaNode('optgroup');opt.label='Indexed page routes / 已索引路径';
        for(const route of [...t31KnownRoutes()].sort()){if(!/^\/(?!\/)[a-zA-Z0-9_/-]*$/.test(route))continue;const o=mediaNode('option',route);o.value='route:'+route;opt.append(o);}
        t31PageFilter.append(opt);t31PageFilter.dataset.ready='1';
    }
    function t31PreviewLink(route,label){
        if(!route||!/^\/(?!\/)[a-zA-Z0-9_/-]*$/.test(route)||!t31KnownRoutes().has(route))return null;
        const a=mediaNode('a',label,'small');a.href='https://t31.titanx7.com'+route;a.target='_blank';a.rel='noopener noreferrer';return a;
    }
    function t31AddLocation(card,key,kind){
        const p=t31Position(key,kind);card.append(mediaNode('div',p.groups.map(g=>t31Groups[g][0]).join(' · '),'small fw-bold text-muted'));
        const row=mediaNode('div',undefined,'d-flex flex-wrap gap-2');
        for(const route of p.routes){const a=t31PreviewLink(route,'Preview '+route+' ↗');if(a)row.append(a);}
        if(!row.childElementCount&&p.groups.length===1&&p.groups[0]!=='other'){
            const a=t31PreviewLink(t31Groups[p.groups[0]][1],'Example page ↗');if(a)row.append(a);
        }
        if(row.childElementCount)card.append(row);
        if(p.sources.length){const d=mediaNode('details',undefined,'small text-muted');d.append(mediaNode('summary','Source references'),mediaNode('div',p.sources.join(' · '),'t31-reference-path'));card.append(d);}
        else card.append(mediaNode('div','No exact page index; check frontend placement.','small text-muted'));
    }
    function t31Changed(before,after){return [...new Set([...Object.keys(before||{}),...Object.keys(after||{})])].filter(k=>before?.[k]!==after?.[k]);}
    function t31ImageState(key,draft,def){
        const saved=t31SavedSettings?.images||{}, pending=saved[key]!==draft.images[key];
        return {saved:saved[key]||def||'',next:pending?(draft.images[key]||def||''):'',pending,restoring:pending&&!Object.hasOwn(draft.images,key),custom:Object.hasOwn(saved,key)};
    }
    function t31UpdateSummary(){
        if(!t31Summary)return;
        if(!mediaReady()){t31Summary.textContent=sectionSaving?'Saving section…':'Select T31 (Brand ID 28) and load its settings.';return;}
        if(!t31SavedSettings){t31Summary.textContent='Saved configuration is invalid or unavailable. Use Advanced JSON to correct it, then save.';return;}
        try{const d=mediaDraft(),s=t31SavedSettings;const counts=[t31Changed(s.images,d.images).length,t31Changed(s.texts.zh,d.texts.zh).length+t31Changed(s.texts.en,d.texts.en).length,t31Changed(s.sections,d.sections).length,t31Changed(s.links,d.links).length];t31Summary.textContent=counts.some(Boolean)?`Pending / 待保存: ${counts[0]} images · ${counts[1]} texts · ${counts[2]} modules · ${counts[3]} links. Click Save Section.`:'No pending changes / 无待保存。Left preview shows last saved configuration.';}catch(err){t31Summary.textContent=err.message;}
        if(t31LastSave&&t31LastSave.counts.some(Boolean)){const n=t31LastSave.counts;t31Summary.textContent+=` · Last save in this editor: ${n[0]} images, ${n[1]} texts, ${n[2]} modules, ${n[3]} links.`;}
        if(t31SaveError)t31Summary.textContent+=' · '+t31SaveError;
    }
    function t31SetSaved(raw){const p=t31SettingsValidation.parseT31Settings(raw);t31SavedSettings=p.errors.length?null:p.settings;return !p.errors.length;}
    function t31ShowView(view){
        if(!['images','texts','sections','advanced'].includes(view))return;
        const prev=t31View;t31View=view;
        t31Help?.querySelectorAll('[data-t31-view]').forEach(b=>{const on=b.dataset.t31View===view;b.setAttribute('aria-pressed',String(on));b.classList.toggle('btn-primary',on);b.classList.toggle('btn-outline-secondary',!on);});
        for(const [id,v] of [['t31MediaManager','images'],['t31TextManager','texts'],['t31ModuleManager','sections'],['t31AdvancedHelp','advanced'],['t31PageToolbar','filter']]){const el=document.getElementById(id);if(el)el.hidden=v==='filter'?view==='advanced':view!==v;}
        updateEditorMode();
        if(prev==='advanced'||view==='sections')refreshMediaManager();else t31UpdateSummary();
    }
    function t31RefreshPageLink(){const a=document.getElementById('t31PagePreview');if(!a)return;const filter=t31PageFilter?.value||'all';const route=filter.startsWith('route:')?filter.slice(6):t31Groups[filter]?.[1];const link=t31PreviewLink(route,'');a.hidden=!link;if(link)a.href=link.href;else a.removeAttribute('href');}
    function t31SectionWrite(key,value){
        if(!mediaReady()||mediaBusy)throw new Error('Select T31 and finish the pending operation.');
        if(!t31SettingsValidation.T31_SECTIONS.includes(key)||!['','show','hide','desktop','mobile'].includes(value))throw new Error('Invalid module mode');
        const draft=mediaDraft();if(value)draft.sections[key]=value;else delete draft.sections[key];t31WriteDraft(draft);t31UpdateSummary();
    }
    function renderModuleCards(){
        if(!t31ModuleCards?.isConnected)return;t31ModuleCards.replaceChildren();
        if(!mediaReady()||!t31SavedSettings){t31ModuleCards.append(mediaNode('p','Load valid T31 settings first.'));return;}
        let d;try{d=mediaDraft();}catch(err){t31ModuleCards.append(mediaNode('p',err.message,'text-danger'));return;}
        for(const key of t31SettingsValidation.T31_SECTIONS.filter(k=>t31MatchesPage(k,'section'))){
            const c=mediaNode('div',undefined,'border rounded p-3 t31-editor-card');c.append(mediaNode('strong',key.replace(/-/g,' ')),mediaNode('div',key,'small text-muted'));t31AddLocation(c,key,'section');
            const status=mediaNode('div',undefined,'small fw-bold');const refresh=()=>{const saved=t31SavedSettings.sections[key],draft=mediaDraft().sections[key];status.textContent=saved!==draft?'Pending / 待保存':saved?'Saved: '+saved:'Default';};refresh();c.append(status);
            const select=mediaNode('select',undefined,'form-select');select.setAttribute('aria-label',key+' visibility');for(const [v,l] of [['','Default / 默认'],['show','Show / 显示'],['hide','Hide / 隐藏'],['desktop','Desktop only / 电脑'],['mobile','Mobile only / 手机']]){const o=mediaNode('option',l);o.value=v;select.append(o);}select.value=d.sections[key]||'';select.disabled=mediaBusy;
            select.addEventListener('change',()=>{try{t31SectionWrite(key,select.value);refresh();}catch(err){select.value=d.sections[key]||'';mediaSetStatus(err.message,true);if(t31Summary)t31Summary.textContent=err.message;}});c.append(select);t31ModuleCards.append(c);
        }
        if(!t31ModuleCards.childElementCount)t31ModuleCards.append(mediaNode('p','No module controls indexed for this page. Select All pages.'));
    }
    t31Help?.querySelectorAll('[data-t31-view]').forEach(b=>b.addEventListener('click',()=>t31ShowView(b.dataset.t31View)));
    t31PageFilter?.addEventListener('change',()=>{mediaPage=0;textPage=0;t31RefreshPageLink();refreshMediaManager();});

    const mediaReady = () => mediaPanel?.isConnected && activeSection === 't31-react-settings' && !sectionLoading && !sectionSaving && loadedSectionKey === activeSection && String(loadedBrandId) === '28' && String(editorBrandId()) === '28';
    const mediaSetStatus = (message, error=false) => { if(mediaStatus){mediaStatus.textContent=message;mediaStatus.className='small mb-2 '+(error?'text-danger':'text-muted');} };
    function mediaDraft() {
        const parsed=t31SettingsValidation.parseT31Settings(readHtml());
        if(parsed.errors.length) throw new Error('Fix JSON before editing images: '+parsed.errors.slice(0,3).join('; '));
        return parsed.settings;
    }
    function mediaWrite(key,value) {
        if(!mediaReady()) throw new Error('The active brand or section changed. Reload T31 before editing.');
        const draft=mediaDraft();
        if(value) draft.images[key]=value; else delete draft.images[key];
        t31WriteDraft(draft);
        mediaSetStatus('Draft updated. Click Save Section to publish to T31.');
        t31UpdateSummary();
    }
    function t31WriteDraft(draft){
        const result=t31SettingsValidation.parseT31Settings(draft);
        if(result.errors.length) throw new Error(result.errors.join('; '));
        const text=JSON.stringify(draft,null,2);
        if(text.length>100000) throw new Error('Configuration exceeds 100000 characters');
        if(cmEditors) cmEditors.setHtml(text);else {htmlEditor.value=text;updateAllLineNumbers();htmlEditor.__boHistory?.recordDiscreteEdit();}
    }
    // Visual text editor shares the same validated draft and brand lock as artwork.
    const textCards=document.getElementById('t31TextCards');
    const textStatus=document.getElementById('t31TextStatus');
    const textSearch=document.getElementById('t31TextSearch');
    const textFilter=document.getElementById('t31TextFilter');
    const textPrev=document.getElementById('t31TextPrev');
    const textNext=document.getElementById('t31TextNext');
    const textPageLabel=document.getElementById('t31TextPage');
    let textPage=0;
    const textSetStatus=(msg,error=false)=>{if(textStatus){textStatus.textContent=msg;textStatus.className='small mb-2 '+(error?'text-danger':'text-muted');}};
    function textWrite(lang,key,value,restore=false){
        if(!mediaReady()||mediaBusy)throw new Error('Select T31 and finish the pending operation.');
        if(!['zh','en'].includes(lang)||!mediaReference||!Object.hasOwn(mediaReference.texts?.[lang]||{},key))throw new Error('Unknown text key.');
        const draft=mediaDraft();
        if(restore)delete draft.texts[lang][key];
        else{
            if(typeof value!=='string')throw new Error('Text must be a string.');
            const original=mediaReference.texts[lang][key];
            const placeholders=x=>[...new Set((x.match(/\{[a-zA-Z0-9_]+\}/g)||[]))].sort().join('|');
            if(placeholders(value)!==placeholders(original))throw new Error('Preserve the original {variable} placeholders.');
            draft.texts[lang][key]=value;
        }
        t31WriteDraft(draft);
        textSetStatus('Text draft updated. Click Save Section to publish.');
        t31UpdateSummary();
    }
    function renderTextCards(){
        if(!textCards?.isConnected)return;
        textCards.replaceChildren();
        if(!mediaReady()){textCards.append(mediaNode('p','Select T31 (Brand ID 28).'));return;}
        if(!mediaReference){textCards.append(mediaNode('p','Loading text reference…'));return;}
        if(!t31SavedSettings){textCards.append(mediaNode('p','Saved configuration is invalid. Open Advanced JSON.'));return;}
        let draft;try{draft=mediaDraft();}catch(err){textCards.append(mediaNode('p',err.message,'text-danger'));return;}
        const defaults=mediaReference.texts||{},pages=mediaReference.textPages||{};
        const keys=[...new Set([...Object.keys(defaults.zh||{}),...Object.keys(defaults.en||{})])].sort();
        const query=(textSearch?.value||'').trim().toLowerCase();
        const filtered=keys.filter(k=>t31MatchesPage(k,'text')&&(textFilter?.value==='pending'?['zh','en'].some(l=>t31SavedSettings.texts[l][k]!==draft.texts[l][k]):textFilter?.value!=='changed'||Object.hasOwn(draft.texts.zh,k)||Object.hasOwn(draft.texts.en,k))&&(!query||[k,defaults.zh?.[k],defaults.en?.[k],draft.texts.zh[k],draft.texts.en[k],...(pages[k]||[]),...t31Position(k,'text').groups.map(g=>t31Groups[g][0])].join(' ').toLowerCase().includes(query)));
        const maxPage=Math.max(1,Math.ceil(filtered.length/12));textPage=Math.min(textPage,maxPage-1);
        if(textPageLabel)textPageLabel.textContent=`${textPage+1} / ${maxPage} · ${filtered.length} keys`;
        if(textPrev)textPrev.disabled=textPage===0||mediaBusy;if(textNext)textNext.disabled=textPage>=maxPage-1||mediaBusy;
        if(!filtered.length){textCards.append(mediaNode('p','No matching text keys.'));return;}
        for(const k of filtered.slice(textPage*12,(textPage+1)*12)){
            const card=mediaNode('div',undefined,'border rounded p-3 t31-editor-card');
            const title=mediaNode('strong',k,'d-block');card.append(title);t31AddLocation(card,k,'text');
            for(const lang of ['zh','en']){
                if(!Object.hasOwn(defaults[lang]||{},k))continue;
                const def=defaults[lang][k],custom=Object.hasOwn(draft.texts[lang],k);
                const label=mediaNode('label',undefined,'small fw-bold d-block');const updateLabel=()=>{const current=mediaDraft().texts[lang][k],saved=t31SavedSettings.texts[lang][k];label.textContent=(lang==='zh'?'中文':'English')+' · '+(current!==saved?'Pending / 待保存':current!==undefined?'Customized':'Default');};updateLabel();card.append(label);
                const input=mediaNode('textarea',undefined,'form-control form-control-sm mb-1');input.rows=3;input.maxLength=4000;input.value=custom?draft.texts[lang][k]:def;input.disabled=mediaBusy;input.setAttribute('aria-label',lang+' '+k);card.append(input);
                const d=mediaNode('details',undefined,'small text-muted mb-1');const original=mediaNode('div',def);original.style.whiteSpace='pre-wrap';d.append(mediaNode('summary','Original text'),original);card.append(d);
                const buttons=mediaNode('div',undefined,'d-flex flex-wrap gap-1 mb-2');
                buttons.append(mediaButton('Apply text to draft',()=>{try{textWrite(lang,k,input.value);updateLabel();}catch(err){textSetStatus(err.message,true);}},'btn btn-sm btn-primary'),mediaButton('Restore default',()=>{try{textWrite(lang,k,'',true);input.value=def;updateLabel();}catch(err){textSetStatus(err.message,true);}}));card.append(buttons);
            }textCards.append(card);
        }
    }
    textSearch?.addEventListener('input',()=>{textPage=0;renderTextCards();});
    textFilter?.addEventListener('change',()=>{textPage=0;renderTextCards();});
    textPrev?.addEventListener('click',()=>{if(textPage>0)textPage--;renderTextCards();});
    textNext?.addEventListener('click',()=>{textPage++;renderTextCards();});
    document.getElementById('t31TextReload')?.addEventListener('click',()=>{renderTextCards();t31UpdateSummary();});
    function mediaPreviewUrl(url) {
        if(!t31SettingsValidation.safeT31Image(url))return '';
        // A relative frontend asset path belongs to T31, not the BO document root.
        return url.startsWith('/') ? new URL(url,'https://t31.titanx7.com').href : url;
    }
    function mediaNode(tag,text,cls) {
        const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;
    }
    function mediaButton(text,action,cls='btn btn-sm btn-outline-secondary') {
        const e=mediaNode('button',text,cls);e.type='button';e.disabled=mediaBusy||!mediaReady();e.addEventListener('click',action);return e;
    }
    function mediaImage(label,url,empty='Built-in / API default') {
        const box=mediaNode('div',undefined,'border rounded p-2 t31-image-preview');
        box.append(mediaNode('div',label,'small fw-bold mb-1'));
        const preview=mediaPreviewUrl(url);
        if(!preview){box.append(mediaNode('div',empty,'small text-muted t31-preview-empty'));return box;}
        const img=mediaNode('img');img.alt=label;img.loading='lazy';img.referrerPolicy='no-referrer';
        img.addEventListener('error',()=>{img.hidden=true;box.append(mediaNode('div','Preview unavailable','small text-muted t31-preview-empty'));},{once:true});
        img.src=preview;box.append(img);return box;
    }
    async function mediaDecode(url) {
        // Check that an actual image is reachable/decodable before putting it into the draft.
        return new Promise((resolve,reject)=>{
            const img=new Image();img.referrerPolicy='no-referrer';
            const timer=setTimeout(()=>{img.onload=null;img.onerror=null;reject(new Error('Image preview timed out'));},15000);
            img.onload=()=>{clearTimeout(timer);if(!img.naturalWidth||!img.naturalHeight)reject(new Error('Invalid image dimensions'));else resolve();};
            img.onerror=()=>{clearTimeout(timer);reject(new Error('Image cannot be previewed. Verify the file or HTTPS URL.'));};img.src=url;
        });
    }
    async function mediaAction(key, action) {
        if(!mediaReady()||mediaBusy)return;
        const sequence=sectionRequestSequence;
        const sameDraft=()=>mediaReady()&&sectionRequestSequence===sequence;
        mediaBusy=true;refreshSectionSaveState();
        try {
            mediaDraft();
            mediaSetStatus('Checking image...');
            const url=await action(sameDraft);
            if(!sameDraft())return;
            if(url)await mediaDecode(mediaPreviewUrl(url));
            if(!sameDraft())return;
            mediaWrite(key,url);
        } catch(err){if(sameDraft())mediaSetStatus(err.message||'Image operation failed. Draft unchanged.',true);}
        finally {mediaBusy=false;refreshSectionSaveState();if(mediaReady()){renderMediaCards();if(t31View==='texts')renderTextCards();if(t31View==='sections')renderModuleCards();t31UpdateSummary();}}
    }
    async function mediaUpload(file, stillCurrent) {
        if(!file||!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)||!file.size||file.size>8*1024*1024)throw new Error('PNG / JPG / WEBP / GIF, maximum 8 MB.');
        const objectUrl=URL.createObjectURL(file);
        try{await mediaDecode(objectUrl);}finally{URL.revokeObjectURL(objectUrl);}
        if(!stillCurrent())throw new Error('Brand or section changed before upload');
        const headers=brandScopedHeaders({'Accept':'application/json'});
        if(headers['X-Brand-Id']!=='28'||!headers.Authorization)throw new Error('T31 administrator session required');
        const form=new FormData();form.append('image',file);
        mediaSetStatus('Uploading T31 artwork...');
        const response=await fetch((NAGA_API_CONFIG.BASE_URL||'').replace(/\/$/,'')+'/customize/t31-artwork/upload'+(scopePanel?'?editorBrandId='+encodeURIComponent(editorBrandId()):''),{method:'POST',headers,body:form});
        const result=await response.json().catch(()=>({}));
        if(!response.ok||result.status!=='success')throw new Error(result.message||'Artwork upload failed (HTTP '+response.status+'). Check that the updated Spring Boot API is deployed.');
        assertResponseBrand(response,'28');
        const url=result.data?.url;
        if(!t31SettingsValidation.safeT31Image(url)||!/^https:\/\//i.test(url)||!/^\/.*\/28\/images\/t31-art-[a-f0-9-]{36}\.(?:png|jpg|webp|gif)$/.test(new URL(url).pathname))throw new Error('Upload returned an unexpected T31 artwork URL');
        return url;
    }
    function renderMediaCards(){
        if(!mediaCards||!mediaPanel?.isConnected)return;
        mediaCards.replaceChildren();
        if(!mediaReady()){mediaCards.append(mediaNode('p','Select T31 (Brand ID 28) and load its settings.'));return;}
        if(!mediaReference){mediaCards.append(mediaNode('p','Loading image reference…'));return;}
        if(!t31SavedSettings){mediaCards.append(mediaNode('p','Saved configuration is invalid. Open Advanced JSON.'));return;}
        let draft;
        try{draft=mediaDraft();}catch(err){mediaCards.append(mediaNode('p',err.message,'text-danger'));return;}
        const labels=Object.assign({},mediaReference.imageLabels||{},mediaReference.imageSlots||{});
        const imageDefaults=mediaReference.images||{};
        const keys=[...new Set([...Object.keys(labels),...Object.keys(imageDefaults),...Object.keys(t31SavedSettings.images),...Object.keys(draft.images)])];
        const query=(mediaSearch?.value||'').trim().toLowerCase();
        const group=mediaGroup?.value||'main';
        const filtered=keys.filter(k=>t31MatchesPage(k,'image')&&(group==='all'||(group==='pending'?t31SavedSettings.images[k]!==draft.images[k]:group==='updated'?!!t31LastSave?.images.has(k):group==='changed'?Object.hasOwn(draft.images,k):Object.hasOwn(labels,k)||Object.hasOwn(draft.images,k)||Object.hasOwn(t31SavedSettings.images,k)))&&(!query||[k,labels[k],...(mediaReference.imagePages?.[k]||[]),...t31Position(k,'image').groups.map(g=>t31Groups[g][0])].join(' ').toLowerCase().includes(query)));
        const pages=Math.max(1,Math.ceil(filtered.length/MEDIA_PAGE_SIZE));mediaPage=Math.min(mediaPage,pages-1);
        if(mediaPageLabel)mediaPageLabel.textContent=`${mediaPage+1} / ${pages} · ${filtered.length} positions`;
        if(mediaPrev)mediaPrev.disabled=mediaPage===0||mediaBusy;if(mediaNext)mediaNext.disabled=mediaPage>=pages-1||mediaBusy;
        if(!filtered.length){mediaCards.append(mediaNode('p','No matching image positions.'));return;}
        for(const key of filtered.slice(mediaPage*MEDIA_PAGE_SIZE,(mediaPage+1)*MEDIA_PAGE_SIZE)){
            const card=mediaNode('div',undefined,'border rounded p-3 t31-editor-card');card.dataset.t31ImageKey=key;
            const def=imageDefaults[key]||'',state=t31ImageState(key,draft,def);
            card.append(mediaNode('strong',labels[key]||key,'d-block'),mediaNode('div',key,'small text-muted t31-reference-path'));
            t31AddLocation(card,key,'image');
            if(!Object.hasOwn(labels,key))card.append(mediaNode('div','Reference candidate: verify the page uses this asset.','small text-muted'));
            card.append(mediaNode('div',state.pending?'Pending / 待保存':state.custom?'Customized / 已自定义':'Default / 默认','small fw-bold '+(state.pending?'text-warning':state.custom?'text-success':'text-muted')));
            if(t31LastSave?.images.has(key))card.append(mediaNode('div','Updated this save / 本次已更新','small text-success'));
            const previews=mediaNode('div',undefined,'t31-preview-pair');
            const left=mediaImage('1. Last saved / 当前',state.saved);left.dataset.t31Preview='saved';
            const right=mediaImage(state.restoring?'2. Restore default / 待恢复':'2. New draft / 待替换',state.next,state.pending?'Built-in / API default':'No new image / 暂无新图');right.dataset.t31Preview='draft';
            previews.append(left,right);card.append(previews);
            const compare=mediaNode('details',undefined,'small');compare.append(mediaNode('summary','Compare original / 查看原图'),mediaImage('Original / 原始素材',def));card.append(compare);
            const url=mediaNode('input',undefined,'form-control form-control-sm');url.type='url';url.placeholder='HTTPS image URL or /assets/...';url.setAttribute('aria-label','Image URL '+key);url.value=draft.images[key]||'';url.disabled=mediaBusy;card.append(url);
            const file=mediaNode('input',undefined,'form-control form-control-sm');file.type='file';file.accept='image/png,image/jpeg,image/webp,image/gif';file.setAttribute('aria-label','Upload image '+key);file.disabled=mediaBusy;card.append(file);
            const actions=mediaNode('div',undefined,'d-flex flex-wrap gap-1 t31-actions');
            actions.append(mediaButton('Upload & replace',()=>{const selected=file.files?.[0];if(!selected){mediaSetStatus('Choose an image file first.',true);return;}mediaAction(key,check=>mediaUpload(selected,check));},'btn btn-sm btn-primary'),mediaButton('Use URL',()=>{const value=url.value.trim();if(!value||!t31SettingsValidation.safeT31Image(value)){mediaSetStatus('Enter a valid HTTPS image or frontend asset URL.',true);return;}mediaAction(key,async()=>value);}),mediaButton('Restore default',()=>{if(mediaBusy||!mediaReady())return;try{mediaWrite(key,'');renderMediaCards();}catch(err){mediaSetStatus(err.message,true);}}));
            if(state.pending)actions.append(mediaButton('Discard change',()=>{if(mediaBusy||!mediaReady())return;try{mediaWrite(key,t31SavedSettings.images[key]||'');renderMediaCards();}catch(err){mediaSetStatus(err.message,true);}}));
            card.append(actions);mediaCards.append(card);
        }
    }
    function refreshMediaManager(){
        if(!mediaPanel?.isConnected)return;
        if(mediaReady()&&!mediaReference&&!mediaReferencePromise){
            mediaReferencePromise=fetch(new URL('assets/t31-react-settings-reference.json?v=t31custom20261206',window.location.href).href,{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('Image reference unavailable');return r.json();}).then(ref=>{mediaReference=ref;t31PopulatePages();t31RefreshPageLink();renderMediaCards();renderTextCards();renderModuleCards();t31UpdateSummary();}).catch(err=>mediaSetStatus(err.message,true)).finally(()=>{mediaReferencePromise=null;});
        }
        renderMediaCards();renderTextCards();renderModuleCards();t31UpdateSummary();
    }
    mediaSearch?.addEventListener('input',()=>{mediaPage=0;renderMediaCards();});
    mediaGroup?.addEventListener('change',()=>{mediaPage=0;renderMediaCards();});
    mediaPrev?.addEventListener('click',()=>{if(mediaPage>0)mediaPage--;renderMediaCards();});
    mediaNext?.addEventListener('click',()=>{mediaPage++;renderMediaCards();});
    mediaReload?.addEventListener('click',refreshMediaManager);

    async function loadSection(sectionKey) {
        if (!scopeAllows(sectionKey)) { setStatus('Choose an active merchant and compatible section first.','error'); return; }
        const sequence = ++sectionRequestSequence;
        const requestedBrand = editorBrandId();
        sectionLoading = true;
        loadedSectionKey = null;
        loadedBrandId = null;
        cleanDraft = null;
        t31SavedSettings = null;
        t31SaveError = '';
        t31LastSave = null;
        if(mediaGroup?.value==='updated')mediaGroup.value='main';
        refreshSectionSaveState();
        setStatus('Loading section...', '');
        refreshMediaManager();
        try {
            const res = await fetch(API_CUSTOMIZE_SECTION_URL + '?key=' + encodeURIComponent(sectionKey) + '&v=' + Date.now() + scopeQuery(requestedBrand), {
                cache: 'no-store',
                headers: brandScopedHeaders({ 'Accept': 'application/json' })
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(json.message || 'Load failed');
            assertResponseBrand(res, requestedBrand);
            if (sequence !== sectionRequestSequence || activeSection !== sectionKey || editorBrandId() !== requestedBrand) return;
            if (!json || json.status !== 'success' || !json.data || json.data.key !== sectionKey) throw new Error('Unexpected section response; previous editor content preserved.');
            const sectionData = withSectionDefaults(sectionKey, json.data);
            setEditors(sectionData);
            loadedSectionKey = sectionKey;
            loadedBrandId = requestedBrand;
            cleanDraft = snapshotDraft();
            if(scopeStorage && json.data.htmlUrl){scopeDescribe();scopeStorage.textContent+=' | Public section: '+json.data.htmlUrl;}
            if (sectionKey === 't31-react-settings') {
                if(String(requestedBrand)==='28')t31SetSaved(sectionData.html);
                mediaSetStatus('');textSetStatus('');
                setStatus(String(requestedBrand) !== '28' ? 'Select T31 (Brand ID 28) before editing. Saving is disabled.' : 'T31 settings loaded. Save valid JSON, then refresh the T31 frontend.', String(requestedBrand) !== '28' ? 'error' : 'success');
                return;
            }
            setStatus(activeSection === 'animation-custom-effects'
                ? (sectionData.usingAnimationTemplate ? 'Example template loaded. Rename the effect, edit it, then Save Section. After that select Custom CSS / JS in Animation Effect and enter the same effect name.' : 'Edit custom animation CSS and optional JS here. Save, then select Custom CSS / JS in Animation Effect and enter the matching effect name.')
                : CHECKIN_KEYS.has(sectionKey)
                    ? (sectionData.usingCheckinTemplate ? 'Optional Check-in template. Save to show here when a campaign is active. Hide Check-in clears this placement only. Keep data-nci hooks and the day template.' : 'Check-in layout loaded. Edit HTML/CSS/JS; keep data-nci hooks and the day template. Use Hide Check-in to clear this placement.')
                    : sectionData.usingDefaultHtml
                    ? 'Current Naga default HTML loaded. CSS and JS are blank so style.css and existing frontend scripts remain in use until you add overrides.'
                    : sectionData.upgradedAuthImages
                        ? 'Existing text Login/Register buttons were converted to uploaded image HTML. Click Save Section to publish this updated layout.'
                        : 'Latest active files loaded.', 'success');
        } catch (err) {
            if (sequence === sectionRequestSequence && activeSection === sectionKey) {
                setStatus((err.message || 'Load failed.') + ' Saving is disabled until this section loads successfully.', 'error');
            }
        } finally {
            if (sequence === sectionRequestSequence) {
                sectionLoading = false;
                refreshSectionSaveState();
                refreshMediaManager();
            }
        }
    }

    async function saveSection() {
        if (!scopeAllows(activeSection) || sectionSaving || sectionLoading || (activeSection === 't31-react-settings' && mediaBusy) || loadedSectionKey !== activeSection || loadedBrandId !== editorBrandId()) {
            setStatus('Section is not fully loaded for this brand. Reload before saving.', 'error');
            return;
        }
        const savingKey = activeSection;
        const savingBrand = loadedBrandId;
        const savingSequence = sectionRequestSequence;
        if (savingKey === 't31-react-settings') {
            if (String(savingBrand) !== '28') { setStatus('Select T31 before saving.', 'error'); return; }
            const result = t31SettingsValidation.parseT31Settings(readHtml());
            if (result.errors.length) { setStatus(result.errors.slice(0, 8).join('; '), 'error'); return; }
        }
        sectionSaving = true;
        if (hideCheckInBtn) hideCheckInBtn.disabled = true;
        if(savingKey==='t31-react-settings'){t31SaveError='';t31UpdateSummary();}
        // Use multipart FormData for layout source instead of URL-encoded source code.
        // The section editor can contain HTML/CSS/JS characters that are commonly flagged by
        // reverse-proxy/WAF form-body rules. Spring's existing @RequestParam endpoint accepts
        // multipart fields directly, so this does not require an API change.
        const payload = new FormData();
        let htmlValue = readHtml();
        let cssValue = readCss();
        const jsValue = readJs();
        const safeHtml = ensureAuthFeedbackMarkup(activeSection, htmlValue);
        const safeCss = ensureAuthFeedbackCss(activeSection, cssValue);
        if (safeHtml !== htmlValue || safeCss !== cssValue) {
            htmlValue = safeHtml;
            cssValue = safeCss;
            if (cmEditors) {
                cmEditors.setHtml(safeHtml);
                cmEditors.setCss(safeCss);
            } else {
                htmlEditor.value = safeHtml;
                cssEditor.value = safeCss;
                updateAllLineNumbers();
                // Auto-corrected content on save is a real edit, not a new document — keep
                // earlier undo history intact and just record this as its own step.
                htmlEditor.__boHistory?.recordDiscreteEdit();
                cssEditor.__boHistory?.recordDiscreteEdit();
            }
        }

        if (CHECKIN_KEYS.has(savingKey) && safeHtml.trim()) {
            const doc = new DOMParser().parseFromString(safeHtml, 'text/html');
            const roots = doc.querySelectorAll('[data-nci-root]');
            const root = roots[0];
            const hooks = ['title','description','dates','days','progress','status','claim','login','refresh'];
            const day = root?.querySelector('template[data-nci-day-template]');
            if (roots.length !== 1 || hooks.some(k => root.querySelectorAll('[data-nci="'+k+'"]').length !== 1) || !day || ['label','reward','status'].some(k => day.content.querySelectorAll('[data-nci-day="'+k+'"]').length !== 1) || day.content.children.length !== 1 || !root.querySelector('button[data-nci="claim"]') || !root.querySelector('button[data-nci="refresh"]') || !root.querySelector('a[data-nci="login"]')) {
                sectionSaving = false; refreshSectionSaveState(); setStatus('Check-in HTML must retain one root, all data-nci controls and one complete day template. Clear HTML to disable the placement.', 'error'); return;
            }
        }

        payload.append('key', savingKey);
        const cssOnly = savingKey === 'home' || savingKey === 't1-react-global';
        if (!cssOnly && savingKey !== 'animation-custom-effects') payload.append('html', safeHtml);
        if (savingKey !== 't31-react-settings') payload.append('css', safeCss);
        if (!cssOnly && savingKey !== 't31-react-settings') payload.append('js', jsValue);

        const submittedDraft = snapshotDraft();
        refreshScopeControls();
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving...';
        setStatus('Saving section files...', '');

        try {
            const res = await fetch(API_CUSTOMIZE_SECTION_URL + (scopePanel?'?editorBrandId='+encodeURIComponent(savingBrand):''), {
                method: 'POST',
                // Do not set Content-Type manually; the browser must add the multipart boundary.
                headers: Object.assign(brandScopedHeaders({ 'Accept': 'application/json' }), { 'X-Brand-Id': savingBrand }),
                body: payload
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || json.status !== 'success') throw new Error(json.message || 'Save failed');
            assertResponseBrand(res, savingBrand);
            if(json.data?.key!==savingKey)throw new Error('Unexpected saved section key; reload to verify.');
            if (activeSection !== savingKey || editorBrandId() !== savingBrand) return;
            if(savingKey==='t31-react-settings'){
                if(savingSequence!==sectionRequestSequence||loadedSectionKey!==savingKey||loadedBrandId!==savingBrand)return;
                // Existing API returns the stored section. Only promote after a valid acknowledged response.
                if(json.data?.key!==savingKey||typeof json.data.html!=='string')throw new Error('Save acknowledged but stored configuration was not returned. Reload to verify.');
                const parsed=t31SettingsValidation.parseT31Settings(json.data.html);
                if(parsed.errors.length)throw new Error('Save acknowledged but returned configuration is invalid. Reload to verify.');
                const prev=t31SavedSettings,next=parsed.settings;
                if(prev){const images=t31Changed(prev.images,next.images);t31LastSave={images:new Set(images),counts:[images.length,t31Changed(prev.texts.zh,next.texts.zh).length+t31Changed(prev.texts.en,next.texts.en).length,t31Changed(prev.sections,next.sections).length,t31Changed(prev.links,next.links).length]};}
                else t31LastSave=null;
                t31SavedSettings=next;
                if(mediaGroup?.value==='pending'&&t31LastSave?.images.size){mediaGroup.value='updated';mediaPage=0;}
                mediaSetStatus('Stored configuration returned by API. Check pending changes before leaving.');textSetStatus('Saved.');
            }
            cleanDraft = submittedDraft;
            setStatus(activeSection === 't31-react-settings' ? 'T31 settings saved. Refresh T31. No other brands changed.' : activeSection === 't1-react-global' ? 'Saved for T1 React only. The existing TitanX7 HTML frontend is not affected.' : activeSection === 'home' ? 'Saved. CSS applies to the selected legacy merchant after refresh.' : activeSection === 'animation-custom-effects' ? 'Saved. Custom animation CSS/JS will be loaded by the managed animation engine after frontend refresh. No server file editing is needed.' : 'Saved for selected merchant '+savingBrand+'. Refresh its frontend to verify display.', 'success');
        } catch (err) {
            if(savingKey==='t31-react-settings'&&savingSequence===sectionRequestSequence&&activeSection===savingKey&&editorBrandId()===savingBrand)t31SaveError=err.message||'Save failed. Draft retained.';
            setStatus(err.message || 'Save failed. Please check Spring Boot API.', 'error');
        } finally {
            sectionSaving = false;
            refreshSectionSaveState();
            saveBtn.innerHTML = '<i class="bi bi-save"></i> Save Section';
            refreshMediaManager();
        }
    }

    document.querySelectorAll('.custom-tab[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.custom-tab[data-tab]').forEach((item) => item.classList.remove('active'));
            document.querySelectorAll('.custom-tab-panel').forEach((panel) => panel.classList.remove('active'));
            btn.classList.add('active');
            const panel = document.getElementById(btn.dataset.tab);
            if (panel) panel.classList.add('active');
            if (btn.dataset.tab === 'layout-sections') loadSection(activeSection);
        });
    });

    sectionBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!scopeAllows(btn.dataset.section) || !allowSwitch()) return;
            sectionBtns.forEach((item) => item.classList.remove('active'));
            btn.classList.add('active');
            activeSection = btn.dataset.section;
            refreshSectionSaveState();
            updateHeader(btn);
            scopeDescribe();
            loadSection(activeSection).catch(() => {});
        });
    });

    t31Example?.addEventListener('click', () => {
        if (activeSection !== 't31-react-settings' || sectionLoading || sectionSaving || mediaBusy || loadedSectionKey !== activeSection || String(loadedBrandId) !== '28' || String(editorBrandId()) !== '28') return;
        if (!window.confirm('Replace the current editor content with an example? This does not save until you click Save Section.')) return;
        const value = JSON.stringify({texts:{zh:{'base.footer.supportDesc':'如需帮助，请联系我们'},en:{'base.footer.supportDesc':'Contact us for assistance'}},images:{},sections:{'footer-buy':'hide','footer-currency':'hide'},links:{'footer-support':'/chat'}},null,2);
        if (cmEditors) cmEditors.setHtml(value); else { htmlEditor.value=value; updateAllLineNumbers(); }
        setStatus('Example loaded locally. Review it before saving.', 'success');
        refreshMediaManager();
    });
    reloadBtn?.addEventListener('click', () => {if(allowSwitch())loadSection(activeSection);});
    saveBtn.addEventListener('click', saveSection);
    hideCheckInBtn?.addEventListener('click',()=>{if(!CHECKIN_KEYS.has(activeSection)||hideCheckInBtn.disabled||sectionSaving||sectionLoading||!scopeAllows(activeSection))return;if(!window.confirm('Hide this check-in placement? Its saved HTML, CSS and JS will be cleared. Campaign and member records are retained.'))return;setEditors({html:'',css:'',js:''});void saveSection();});
    if(scopePanel){sectionBtns.forEach(b=>{b.hidden=true;b.style.setProperty('display','none','important');});saveBtn.disabled=true;reloadBtn.disabled=true;}
    updateHeader(document.querySelector('.layout-section-item.active'));

    (async function bootLayoutEditors() {
        try {
            /* `?v=` is the module's own content hash (same rule as every page's asset pin):
               the router re-enters this page by re-running this script, and a stale copy of
               the module in the HTTP cache would keep the old behaviour for the whole session.
               Recompute it after editing assets/js/layout-section.js:
               sha1 of the file with CRLF normalised to LF, first 8 hex chars. */
            const cm6Url = new URL('assets/js/layout-section.js?v=293f51af', window.location.href).href;
            const mod = await import(cm6Url);
            cmEditors = mod.mountLayoutCodeEditors({
                html: htmlEditor,
                css: cssEditor,
                js: jsEditor
            });
            window.BO_LAYOUT_CM6 = cmEditors;
        } catch (err) {
            console.warn('[layout-section] CodeMirror 6 unavailable, using textarea fallback.', err);
            window.__layoutCm6Error = String(err && err.message ? err.message : err);
            [htmlEditor, cssEditor, jsEditor].forEach(bindLineNumbers);
        }
        if(await initScope())loadSection(activeSection);
    })();
})();
})();
