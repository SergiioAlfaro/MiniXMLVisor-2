// Table & Card Visualization Logic - MiniXMLVisor

let isAdmin = false;
let filename = '';
let data = [];
let headers = [];
let columnConfigs = {}; // { colName: { type: 'text'|'image'|'select'|'link'|'description'|'youtube', options: [] } }
let viewMode = 'table'; // 'table' | 'cards'
let rootTag = 'root';
let itemTag = ''; // Se detecta del propio archivo; 'item' solo si el archivo no tiene filas
let sortConfig = { key: null, direction: 'asc' };
let directoryHandle = null;
let currentConfigCol = null;

// Independent Filters State (Requirement 6)
let advFilters = [];
let advFilterLogic = 'AND'; // 'AND' | 'OR'

// Image URL in-memory cache
const imageCache = new Map();

// ==============================================================================
// Utilidades de seguridad (escapado HTML / validación de valores no confiables)
// ==============================================================================
const ALLOWED_FITS = ['contain', 'cover'];
const ALLOWED_POS = ['center', 'top', 'bottom', 'left', 'right'];
const ALLOWED_DENSITY = ['compact', 'normal', 'spacious'];
const ALLOWED_VIEWS = ['table', 'cards'];
const RESERVED_COLUMNS = ['id', 'config'];

function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function pick(value, allowed, fallback) {
    return allowed.includes(value) ? value : fallback;
}

// Solo permite enlaces http(s); cualquier otro esquema (javascript:, data:...) se descarta
function safeHttpUrl(value) {
    const url = normalizeUrl(value);
    return /^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : '';
}

// Nombre de elemento XML válido (sin espacios, sin símbolos, no empieza por número)
function isValidXmlName(name) {
    return /^[A-Za-z_\u00C0-\uFFFF][\w.\-\u00B7\u00C0-\uFFFF]*$/.test(name) && !/^xml/i.test(name);
}

// El nombre de archivo viene de la URL: solo se admiten nombres simples terminados en .xml
function isSafeFilename(name) {
    return typeof name === 'string' && name.length > 0 && name.length <= 200 &&
        /\.xml$/i.test(name) && !/[\\/\u0000-\u001F]/.test(name) && name !== '.xml';
}

// Directorio de imágenes: solo ruta relativa simple (evita '..', URLs externas y rutas absolutas)
function getImagesDir() {
    const dir = (localStorage.getItem('minixml_imagesDir') || 'imagenes').trim();
    return /^[\w\-. ]+(\/[\w\-. ]+)*$/.test(dir) && !dir.includes('..') ? dir : 'imagenes';
}

function encodePath(path) {
    return path.split('/').map(encodeURIComponent).join('/');
}

function isSafeAvatarUrl(url) {
    return typeof url === 'string' && /^(data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+|https?:\/\/[^\s"'<>]+)$/i.test(url);
}

function isSafeIconClass(icon) {
    return typeof icon === 'string' && /^fa-[a-z0-9-]{1,40}$/.test(icon);
}

// IndexedDB for Handles & Images
const DB_NAME = 'XMLManagerDB';
const STORE_NAME = 'handles';
const IMG_DB_NAME = 'XMLManagerImagesDB';
const IMG_STORE = 'images';

// DOM Elements
const fileNameDisplay = document.getElementById('fileNameDisplay');
const tableStats = document.getElementById('tableStats');
const filterInput = document.getElementById('filterInput');
const saveBtn = document.getElementById('saveBtn');
const downloadBtn = document.getElementById('downloadBtn');
const adminToolbar = document.getElementById('adminToolbar');
let tableHeaders = document.getElementById('tableHeaders');
let tableBody = document.getElementById('tableBody');
const addRowBtn = document.getElementById('addRowBtn');
const addColBtn = document.getElementById('addColBtn');
const adminToggle = document.getElementById('adminToggle');
const navAvatarContainer = document.getElementById('navAvatarContainer');

// Independent Filters DOM Elements
const toggleAdvFiltersBtn = document.getElementById('toggleAdvFiltersBtn');
const advFiltersPanel = document.getElementById('advFiltersPanel');
const closeAdvFiltersBtn = document.getElementById('closeAdvFiltersBtn');
const filterLogicSelect = document.getElementById('filterLogicSelect');
const addFilterConditionBtn = document.getElementById('addFilterConditionBtn');
const clearAdvFiltersBtn = document.getElementById('clearAdvFiltersBtn');
const filterConditionsContainer = document.getElementById('filterConditionsContainer');
const activeFilterChips = document.getElementById('activeFilterChips');
const activeFiltersBadge = document.getElementById('activeFiltersBadge');

// Column Reorder Modal DOM Elements (Requirement 3)
const reorderColsBtn = document.getElementById('reorderColsBtn');
const colReorderModal = document.getElementById('colReorderModal');
const closeColReorderModal = document.getElementById('closeColReorderModal');
const colReorderList = document.getElementById('colReorderList');
const resetColOrderBtn = document.getElementById('resetColOrderBtn');
const applyColOrderBtn = document.getElementById('applyColOrderBtn');

// Options Modal Elements
const titleKeySelect = document.getElementById('titleKeySelect');
const optionsBtn = document.getElementById('optionsBtn');
const optionsModal = document.getElementById('optionsModal');
const closeOptionsModal = document.getElementById('closeOptionsModal');
const saveOptionsBtn = document.getElementById('saveOptionsBtn');
const defaultViewSelect = document.getElementById('defaultViewSelect');
const defaultFitSelect = document.getElementById('defaultFitSelect');
const defaultPosSelect = document.getElementById('defaultPosSelect');
const tableDensitySelect = document.getElementById('tableDensitySelect');
const showRowNumbersToggle = document.getElementById('showRowNumbersToggle');
const relationsList = document.getElementById('relationsList');

// Helper UI feedback (Toast & In-App Confirm)
function showToast(message, type = 'info') {
    let container = document.querySelector('.minixml-toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'minixml-toast-container';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `minixml-toast toast-${type}`;
    const icon = type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-exclamation-triangle' : 'fa-info-circle';
    toast.innerHTML = `<i class="fas ${icon}"></i> <span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

function showConfirm(message, onConfirm) {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-modal-overlay';
    overlay.innerHTML = `
        <div class="confirm-modal-box">
            <h4 style="font-size: 1rem; font-weight: 700; color: var(--black); margin-bottom: 0.75rem;">
                <i class="fas fa-question-circle" style="color: var(--purple-600); margin-right: 0.4rem;"></i> Confirmación
            </h4>
            <p style="font-size: 0.875rem; color: var(--neutral-600); margin-bottom: 1.25rem; line-height: 1.4;">${escapeHtml(message)}</p>
            <div style="display: flex; justify-content: flex-end; gap: 0.5rem;">
                <button type="button" class="btn-secondary" id="confirmCancelBtn" style="padding: 0.4rem 0.8rem; font-size: 0.8rem;">Cancelar</button>
                <button type="button" class="btn-primary" id="confirmOkBtn" style="background: var(--purple-600); padding: 0.4rem 0.8rem; font-size: 0.8rem;">Confirmar</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector('#confirmCancelBtn').addEventListener('click', () => overlay.remove());
    overlay.querySelector('#confirmOkBtn').addEventListener('click', () => {
        overlay.remove();
        onConfirm();
    });
}

function showPrompt(title, placeholder, onConfirm) {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-modal-overlay';
    overlay.innerHTML = `
        <div class="confirm-modal-box">
            <h4 style="font-size: 1rem; font-weight: 700; color: var(--black); margin-bottom: 0.75rem;">
                <i class="fas fa-columns" style="color: var(--purple-600); margin-right: 0.4rem;"></i> ${title}
            </h4>
            <input type="text" id="promptInput" placeholder="${placeholder}" style="width: 100%; padding: 0.6rem 0.8rem; border-radius: 8px; border: 1px solid var(--neutral-300); margin-bottom: 1.25rem; font-size: 0.9rem;">
            <div style="display: flex; justify-content: flex-end; gap: 0.5rem;">
                <button type="button" class="btn-secondary" id="promptCancelBtn" style="padding: 0.4rem 0.8rem; font-size: 0.8rem;">Cancelar</button>
                <button type="button" class="btn-primary" id="promptOkBtn" style="background: var(--purple-600); padding: 0.4rem 0.8rem; font-size: 0.8rem;">Aceptar</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);
    const input = overlay.querySelector('#promptInput');
    input.focus();
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            overlay.querySelector('#promptOkBtn').click();
        }
    });
    overlay.querySelector('#promptCancelBtn').addEventListener('click', () => overlay.remove());
    overlay.querySelector('#promptOkBtn').addEventListener('click', () => {
        const val = input.value.trim();
        overlay.remove();
        if (val) onConfirm(val);
    });
}

// Column Config Modal Elements
const colConfigModal = document.getElementById('colConfigModal');
const closeColModal = document.getElementById('closeColModal');
const colTypeSelect = document.getElementById('colTypeSelect');
const selectOptionsGroup = document.getElementById('selectOptionsGroup');
const colOptionsText = document.getElementById('colOptionsText');
const saveColConfigBtn = document.getElementById('saveColConfigBtn');

// Lightbox Elements
const lightboxModal = document.getElementById('lightboxModal');
const lightboxImg = document.getElementById('lightboxImg');
const closeLightbox = document.getElementById('closeLightbox');

// Relational Info Modal Elements
const infoModal = document.getElementById('infoModal');
const infoModalBody = document.getElementById('infoModalBody');
const closeInfoModal = document.getElementById('closeInfoModal');

// ==============================================================================
// 1. Storage & Database Utilities
// ==============================================================================
async function getHandlesDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function loadDirectoryHandle() {
    try {
        const db = await getHandlesDB();
        const tx = db.transaction(STORE_NAME, 'readonly');
        return new Promise((resolve) => {
            const req = tx.objectStore(STORE_NAME).get('directory');
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        });
    } catch(e) {
        return null;
    }
}

async function getImagesDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(IMG_DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(IMG_STORE, { keyPath: 'name' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function getImageBlobFromIndexedDB(filename) {
    try {
        const db = await getImagesDB();
        const tx = db.transaction(IMG_STORE, 'readonly');
        return new Promise((resolve) => {
            const store = tx.objectStore(IMG_STORE);
            const req = store.get(filename);
            req.onsuccess = () => {
                if (req.result && req.result.blob) {
                    resolve(req.result.blob);
                } else {
                    // Try lowercase search
                    const allReq = store.getAll();
                    allReq.onsuccess = () => {
                        const items = allReq.result || [];
                        const match = items.find(i => (i.name || '').toLowerCase() === filename.toLowerCase());
                        resolve(match ? match.blob : null);
                    };
                    allReq.onerror = () => resolve(null);
                }
            };
            req.onerror = () => resolve(null);
        });
    } catch(e) {
        return null;
    }
}

// ==============================================================================
// 2. Requirement 1: Dedicated Image Directory Resolution
// ==============================================================================
async function resolveImageSrc(rawPath) {
    if (!rawPath || typeof rawPath !== 'string') return '';
    const trimmed = rawPath.trim();
    if (!trimmed) return '';

    // If it's already an absolute web URL or data/blob URI
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
        return trimmed;
    }

    const configuredImgDir = getImagesDir();
    const escapedDir = configuredImgDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cleanPattern = new RegExp(`^(\\.\\/|\\/)?(${escapedDir}\\/|imagenes\\/)?`, 'i');
    const cleanFilename = trimmed.replace(cleanPattern, '').trim();
    if (!cleanFilename) return '';

    // 1. Check in-memory cache
    if (imageCache.has(cleanFilename)) {
        return imageCache.get(cleanFilename);
    }

    // 2. Check IndexedDB store from user configuration catalog
    const idbBlob = await getImageBlobFromIndexedDB(cleanFilename);
    if (idbBlob) {
        const blobUrl = URL.createObjectURL(idbBlob);
        imageCache.set(cleanFilename, blobUrl);
        return blobUrl;
    }

    // 3. Check Directory Handle (Local Linked Folder)
    if (directoryHandle) {
        // First check inside the dedicated image subdirectory
        try {
            const imgDirHandle = await directoryHandle.getDirectoryHandle(configuredImgDir);
            const fileHandle = await imgDirHandle.getFileHandle(cleanFilename);
            const file = await fileHandle.getFile();
            const blobUrl = URL.createObjectURL(file);
            imageCache.set(cleanFilename, blobUrl);
            return blobUrl;
        } catch(e) {}

        // Next check inside root directory of the handle
        try {
            const fileHandle = await directoryHandle.getFileHandle(cleanFilename);
            const file = await fileHandle.getFile();
            const blobUrl = URL.createObjectURL(file);
            imageCache.set(cleanFilename, blobUrl);
            return blobUrl;
        } catch(e) {}
    }

    // 4. Check Web Server static directory: /${configuredImgDir}/${cleanFilename}
    try {
        const serverPath = `${encodePath(configuredImgDir)}/${encodePath(cleanFilename)}`;
        const res = await fetch(serverPath, { method: 'HEAD' });
        if (res.ok) {
            imageCache.set(cleanFilename, serverPath);
            return serverPath;
        }
    } catch(e) {}

    // Fallback: Return relative path so browser attempts to load it directly
    const fallbackPath = `${encodePath(configuredImgDir)}/${encodePath(cleanFilename)}`;
    imageCache.set(cleanFilename, fallbackPath);
    return fallbackPath;
}

async function loadLocalImages() {
    const pendingImages = document.querySelectorAll('.local-img-pending');
    for (const img of pendingImages) {
        const rawPath = img.getAttribute('data-local-path');
        if (!rawPath) continue;

        try {
            const resolved = await resolveImageSrc(rawPath);
            if (resolved) {
                img.src = resolved;
            }
        } catch (e) {
            console.warn(`Could not resolve image: ${rawPath}`, e);
        } finally {
            img.classList.remove('local-img-pending');
        }
    }
}

// ==============================================================================
// 3. User Avatar & Navbar Setup
// ==============================================================================
function renderUserAvatar() {
    if (!navAvatarContainer) return;
    const avatarUrl = localStorage.getItem('minixml_avatarUrl');
    const avatarIcon = localStorage.getItem('minixml_avatarIcon') || 'fa-user';
    const userName = localStorage.getItem('minixml_userName') || 'Usuario';

    const userBtn = document.getElementById('userProfileBtn');
    if (userBtn) {
        userBtn.title = `Perfil de ${userName} (Configuración)`;
        let nameSpan = userBtn.querySelector('.nav-user-label');
        if (!nameSpan) {
            nameSpan = document.createElement('span');
            nameSpan.className = 'nav-user-label';
            userBtn.prepend(nameSpan);
        }
        nameSpan.textContent = userName;
    }

    navAvatarContainer.innerHTML = '';
    if (avatarUrl && isSafeAvatarUrl(avatarUrl)) {
        const img = document.createElement('img');
        img.src = avatarUrl;
        img.className = 'nav-avatar-img';
        img.alt = userName;
        navAvatarContainer.appendChild(img);
    } else {
        const icon = document.createElement('i');
        icon.className = `fas ${isSafeIconClass(avatarIcon) ? avatarIcon : 'fa-user'}`;
        navAvatarContainer.appendChild(icon);
    }
}

function updateAdminToggleUI() {
    if (!adminToggle) return;
    adminToggle.textContent = isAdmin ? 'Modo Administrador' : 'Modo Visualización';
    adminToggle.classList.toggle('admin-active', isAdmin);

    if (isAdmin) {
        adminToolbar.classList.remove('hidden');
    } else {
        adminToolbar.classList.add('hidden');
    }
}

// ==============================================================================
// 4. XML Parsing and Fetching
// ==============================================================================
async function fetchXml() {
    if (!filename) return;
    fileNameDisplay.textContent = filename;

    if (!isSafeFilename(filename)) {
        renderError('Nombre de archivo no válido. Solo se admiten archivos .xml situados directamente en la carpeta.');
        return;
    }

    try {
        let xmlText = '';
        directoryHandle = await loadDirectoryHandle();

        if (directoryHandle) {
            const options = { mode: 'readwrite' };
            const permission = await directoryHandle.queryPermission(options);
            if (permission === 'granted') {
                try {
                    const fileHandle = await directoryHandle.getFileHandle(filename);
                    const file = await fileHandle.getFile();
                    xmlText = await file.text();
                } catch(err) {
                    console.warn('File not found in directory handle, falling back to sample XML:', err);
                }
            } else {
                renderRestoreAccess(directoryHandle.name);
                return;
            }
        }

        // Fallback: If not found in directory handle, load from /XMLs/
        if (!xmlText) {
            const sampleRes = await fetch(`XMLs/${encodeURIComponent(filename)}`);
            if (sampleRes.ok) {
                xmlText = await sampleRes.text();
            } else {
                renderError(`No se pudo cargar el archivo "${filename}". Vuelve al panel principal o verifica que exista en la carpeta XMLs.`);
                return;
            }
        }

        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlText, "text/xml");

        if (xmlDoc.getElementsByTagName("parsererror").length > 0) {
            renderError('Error de sintaxis en el archivo XML.');
            return;
        }

        const root = xmlDoc.documentElement;
        rootTag = root.tagName || 'root';

        const items = root.children;
        data = [];
        columnConfigs = {};
        itemTag = '';
        const allKeys = new Set();

        for (let i = 0; i < items.length; i++) {
            const item = items[i];

            if (item.tagName === 'config') {
                try {
                    const parsedConfig = JSON.parse(item.textContent);
                    if (parsedConfig && typeof parsedConfig === 'object' && !Array.isArray(parsedConfig)) {
                        columnConfigs = parsedConfig;
                    }
                } catch(e) {}
                continue;
            }

            if (!itemTag) itemTag = item.tagName;

            const row = {};
            row.id = item.getAttribute('id') || `row_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
            row._tag = item.tagName;
            // fit/pos se validan: acaban dentro de atributos HTML
            const fitAttr = item.getAttribute('fit');
            const posAttr = item.getAttribute('pos');
            row._fit = ALLOWED_FITS.includes(fitAttr) ? fitAttr : null;
            row._pos = ALLOWED_POS.includes(posAttr) ? posAttr : null;

            for (let j = 0; j < item.children.length; j++) {
                const child = item.children[j];
                if (child.tagName === 'id') { // 'id' está reservado para el atributo de la fila
                    if (!item.getAttribute('id') && child.textContent.trim()) row.id = child.textContent.trim();
                    continue;
                }
                row[child.tagName] = child.textContent;
                allKeys.add(child.tagName);
            }
            data.push(row);
        }
        if (!itemTag) itemTag = 'item';

        headers = Array.from(allKeys);

        // Check if there's a stored custom column order for this file
        const storedOrder = localStorage.getItem(`minixml_cols_${filename}`);
        if (storedOrder) {
            try {
                const parsedOrder = JSON.parse(storedOrder);
                // Keep only existing headers and append any new ones
                const ordered = parsedOrder.filter(h => headers.includes(h));
                headers.forEach(h => {
                    if (!ordered.includes(h)) ordered.push(h);
                });
                headers = ordered;
            } catch(e) {}
        }

        renderView();
    } catch (error) {
        console.error('Error fetching XML:', error);
        fileNameDisplay.textContent = 'Error al cargar';
        renderError(`Ocurrió un error inesperado al leer "${filename}": ${error.message}`);
    }
}

// ==============================================================================
// 5. Requirement 6: Independent Multi-Condition Filter Engine
// ==============================================================================
function initAdvFilters() {
    if (!toggleAdvFiltersBtn) return;

    toggleAdvFiltersBtn.addEventListener('click', () => {
        advFiltersPanel.classList.toggle('hidden');
        if (!advFiltersPanel.classList.contains('hidden') && advFilters.length === 0) {
            addFilterCondition();
        }
    });

    closeAdvFiltersBtn.addEventListener('click', () => {
        advFiltersPanel.classList.add('hidden');
    });

    filterLogicSelect.addEventListener('change', () => {
        advFilterLogic = filterLogicSelect.value;
        renderAdvFilters();
        renderView();
    });

    addFilterConditionBtn.addEventListener('click', () => {
        addFilterCondition();
    });

    clearAdvFiltersBtn.addEventListener('click', () => {
        advFilters = [];
        renderAdvFilters();
        renderView();
    });
}

function addFilterCondition(column = '', op = 'contains', value = '') {
    const defaultCol = column || (headers.length > 0 ? headers[0] : '');
    advFilters.push({
        id: Date.now() + Math.random().toString(36).substr(2, 4),
        column: defaultCol,
        op,
        value,
        enabled: true
    });
    renderAdvFilters();
    renderView();
}

function renderAdvFilters() {
    if (!filterConditionsContainer) return;
    filterConditionsContainer.innerHTML = '';

    if (advFilters.length === 0) {
        filterConditionsContainer.innerHTML = `
            <div style="text-align: center; padding: 1rem; color: var(--neutral-400); font-size: 0.8rem; background: var(--neutral-50); border-radius: 8px;">
                No hay filtros independientes aplicados. Haz clic en <b>"Añadir Filtro"</b> para crear reglas personalizadas.
            </div>
        `;
    } else {
        advFilters.forEach((filter, index) => {
            const row = document.createElement('div');
            row.className = 'adv-filter-row';

            const colOptions = headers.map(h => `<option value="${escapeHtml(h)}" ${h === filter.column ? 'selected' : ''}>${escapeHtml(h)}</option>`).join('');

            row.innerHTML = `
                <div style="display: flex; align-items: center; gap: 0.35rem;">
                    <input type="checkbox" ${filter.enabled ? 'checked' : ''} onchange="toggleFilterEnabled(${index})" title="Activar/Desactivar regla">
                    <span style="font-size: 0.75rem; font-weight: 700; color: var(--purple-700);">#${index + 1}</span>
                </div>
                <select class="filter-col-select" onchange="updateFilterColumn(${index}, this.value)" style="padding: 0.35rem 0.6rem; border-radius: 6px; border: 1px solid var(--neutral-300); font-size: 0.75rem; background: white;">
                    ${colOptions}
                </select>
                <select class="filter-op-select" onchange="updateFilterOp(${index}, this.value)" style="padding: 0.35rem 0.6rem; border-radius: 6px; border: 1px solid var(--neutral-300); font-size: 0.75rem; background: white;">
                    <option value="contains" ${filter.op === 'contains' ? 'selected' : ''}>Contiene</option>
                    <option value="not_contains" ${filter.op === 'not_contains' ? 'selected' : ''}>No contiene</option>
                    <option value="equals" ${filter.op === 'equals' ? 'selected' : ''}>Es igual a</option>
                    <option value="not_equals" ${filter.op === 'not_equals' ? 'selected' : ''}>No es igual a</option>
                    <option value="starts_with" ${filter.op === 'starts_with' ? 'selected' : ''}>Empieza por</option>
                    <option value="ends_with" ${filter.op === 'ends_with' ? 'selected' : ''}>Termina por</option>
                    <option value="gt" ${filter.op === 'gt' ? 'selected' : ''}>Mayor que (&gt;)</option>
                    <option value="lt" ${filter.op === 'lt' ? 'selected' : ''}>Menor que (&lt;)</option>
                    <option value="gte" ${filter.op === 'gte' ? 'selected' : ''}>Mayor o igual (&gt;=)</option>
                    <option value="lte" ${filter.op === 'lte' ? 'selected' : ''}>Menor o igual (&lt;=)</option>
                    <option value="empty" ${filter.op === 'empty' ? 'selected' : ''}>Está vacío</option>
                    <option value="not_empty" ${filter.op === 'not_empty' ? 'selected' : ''}>No está vacío</option>
                </select>
                <input type="text" class="filter-val-input"  value="${escapeHtml(filter.value || '')}" placeholder="Valor..." oninput="updateFilterVal(${index}, this.value)" style="flex: 1; min-width: 120px; padding: 0.35rem 0.6rem; border-radius: 6px; border: 1px solid var(--neutral-300); font-size: 0.75rem; ${filter.op === 'empty' || filter.op === 'not_empty' ? 'display: none;' : ''}">
                <button class="btn-icon" onclick="deleteFilter(${index})" style="color: var(--red-500); background: transparent;" title="Eliminar regla">
                    <i class="fas fa-trash"></i>
                </button>
            `;
            filterConditionsContainer.appendChild(row);
        });
    }

    renderFilterChips();
}

function updateFilterBadge() {
    const activeCount = advFilters.filter(f => f.enabled && (f.value || f.op === 'empty' || f.op === 'not_empty')).length;
    activeFiltersBadge.textContent = activeCount;
    if (activeCount > 0) {
        toggleAdvFiltersBtn.style.borderColor = 'var(--purple-600)';
        toggleAdvFiltersBtn.style.color = 'var(--purple-700)';
        toggleAdvFiltersBtn.style.background = 'var(--purple-50)';
    } else {
        toggleAdvFiltersBtn.style.borderColor = '';
        toggleAdvFiltersBtn.style.color = '';
        toggleAdvFiltersBtn.style.background = '';
    }
}

function renderFilterChips() {
    updateFilterBadge();
    if (!activeFilterChips) return;
    activeFilterChips.innerHTML = '';

    advFilters.forEach((filter, index) => {
        if (!filter.value && filter.op !== 'empty' && filter.op !== 'not_empty') return;

        const chip = document.createElement('span');
        chip.className = `filter-chip ${filter.enabled ? '' : 'disabled'}`;
        chip.innerHTML = `
            <span onclick="toggleFilterEnabled(${index})" style="cursor: pointer;">
                <b>${escapeHtml(filter.column)}</b> ${getOpLabel(filter.op)} <i>${escapeHtml(filter.value || '')}</i>
            </span>
            <i class="fas fa-times" onclick="deleteFilter(${index})" style="cursor: pointer; opacity: 0.7;" title="Eliminar"></i>
        `;
        activeFilterChips.appendChild(chip);
    });
}

function getOpLabel(op) {
    switch (op) {
        case 'contains': return 'contiene';
        case 'not_contains': return 'no contiene';
        case 'equals': return '=';
        case 'not_equals': return '≠';
        case 'starts_with': return 'empieza con';
        case 'ends_with': return 'termina con';
        case 'gt': return '>';
        case 'lt': return '<';
        case 'gte': return '>=';
        case 'lte': return '<=';
        case 'empty': return 'está vacío';
        case 'not_empty': return 'no vacío';
        default: return ':';
    }
}

window.toggleFilterEnabled = (idx) => {
    advFilters[idx].enabled = !advFilters[idx].enabled;
    renderAdvFilters();
    renderView();
};

window.updateFilterColumn = (idx, col) => {
    advFilters[idx].column = col;
    renderAdvFilters();
    renderView();
};

window.updateFilterOp = (idx, op) => {
    advFilters[idx].op = op;
    renderAdvFilters();
    renderView();
};

window.updateFilterVal = (idx, val) => {
    advFilters[idx].value = val;
    renderFilterChips();
    renderView();
};

window.deleteFilter = (idx) => {
    advFilters.splice(idx, 1);
    renderAdvFilters();
    renderView();
};

function matchesAdvFilters(row) {
    const activeRules = advFilters.filter(f => f.enabled && (f.value !== '' || f.op === 'empty' || f.op === 'not_empty'));
    if (activeRules.length === 0) return true;

    const results = activeRules.map(rule => {
        const rawCell = row[rule.column];
        const cellStr = (rawCell === undefined || rawCell === null) ? '' : String(rawCell).trim();
        const ruleVal = (rule.value || '').trim();

        const lowerCell = cellStr.toLowerCase();
        const lowerVal = ruleVal.toLowerCase();

        switch (rule.op) {
            case 'contains':
                return lowerCell.includes(lowerVal);
            case 'not_contains':
                return !lowerCell.includes(lowerVal);
            case 'equals':
                return lowerCell === lowerVal;
            case 'not_equals':
                return lowerCell !== lowerVal;
            case 'starts_with':
                return lowerCell.startsWith(lowerVal);
            case 'ends_with':
                return lowerCell.endsWith(lowerVal);
            case 'gt': {
                const numCell = parseFloat(cellStr.replace(',', '.'));
                const numVal = parseFloat(ruleVal.replace(',', '.'));
                return !isNaN(numCell) && !isNaN(numVal) ? numCell > numVal : lowerCell > lowerVal;
            }
            case 'lt': {
                const numCell = parseFloat(cellStr.replace(',', '.'));
                const numVal = parseFloat(ruleVal.replace(',', '.'));
                return !isNaN(numCell) && !isNaN(numVal) ? numCell < numVal : lowerCell < lowerVal;
            }
            case 'gte': {
                const numCell = parseFloat(cellStr.replace(',', '.'));
                const numVal = parseFloat(ruleVal.replace(',', '.'));
                return !isNaN(numCell) && !isNaN(numVal) ? numCell >= numVal : lowerCell >= lowerVal;
            }
            case 'lte': {
                const numCell = parseFloat(cellStr.replace(',', '.'));
                const numVal = parseFloat(ruleVal.replace(',', '.'));
                return !isNaN(numCell) && !isNaN(numVal) ? numCell <= numVal : lowerCell <= lowerVal;
            }
            case 'empty':
                return cellStr === '';
            case 'not_empty':
                return cellStr !== '';
            default:
                return true;
        }
    });

    if (advFilterLogic === 'OR') {
        return results.some(r => r === true);
    } else {
        return results.every(r => r === true);
    }
}

// Quick Search + Adv Filters + Sorting
function getProcessedData() {
    const filterValue = filterInput ? filterInput.value.toLowerCase().trim() : "";

    let filtered = data.filter(row => {
        // 1. Global quick search
        const matchesGlobal = !filterValue || Object.entries(row).some(([k, val]) => {
            if (k.startsWith('_') || k === 'id') return false;
            return String(val || "").toLowerCase().includes(filterValue);
        });

        if (!matchesGlobal) return false;

        // 2. Independent Filters
        return matchesAdvFilters(row);
    });

    if (sortConfig.key) {
        filtered.sort((a, b) => {
            const aVal = String(a[sortConfig.key] || "");
            const bVal = String(b[sortConfig.key] || "");
            const numA = parseFloat(aVal.replace(',', '.'));
            const numB = parseFloat(bVal.replace(',', '.'));

            if (!isNaN(numA) && !isNaN(numB)) {
                return sortConfig.direction === 'asc' ? numA - numB : numB - numA;
            }

            const cmp = aVal.localeCompare(bVal, 'es', { numeric: true, sensitivity: 'base' });
            return sortConfig.direction === 'asc' ? cmp : -cmp;
        });
    }

    return filtered;
}

// ==============================================================================
// 6. Requirement 3: Free Column Reordering Logic
// ==============================================================================
window.moveColLeft = (index) => {
    if (index <= 0) return;
    const item = headers.splice(index, 1)[0];
    headers.splice(index - 1, 0, item);
    saveColumnOrderLocally();
    renderView();
    saveBtn.classList.remove('hidden');
};

window.moveColRight = (index) => {
    if (index >= headers.length - 1) return;
    const item = headers.splice(index, 1)[0];
    headers.splice(index + 1, 0, item);
    saveColumnOrderLocally();
    renderView();
    saveBtn.classList.remove('hidden');
};

function reorderColumns(from, to) {
    if (from === to || from < 0 || to < 0 || from >= headers.length || to >= headers.length) return;
    const item = headers.splice(from, 1)[0];
    headers.splice(to, 0, item);
    saveColumnOrderLocally();
    renderView();
    saveBtn.classList.remove('hidden');
}

function saveColumnOrderLocally() {
    if (filename) {
        localStorage.setItem(`minixml_cols_${filename}`, JSON.stringify(headers));
    }
}

// Modal for Column Reordering
if (reorderColsBtn) {
    reorderColsBtn.addEventListener('click', openColReorderModal);
}
if (closeColReorderModal) {
    closeColReorderModal.addEventListener('click', () => colReorderModal.classList.add('hidden'));
}
if (resetColOrderBtn) {
    resetColOrderBtn.addEventListener('click', () => {
        modalOrder.sort((a, b) => a.localeCompare(b));
        populateColReorderList();
    });
}
if (applyColOrderBtn) {
    applyColOrderBtn.addEventListener('click', () => {
        headers = modalOrder.slice();
        saveColumnOrderLocally();
        colReorderModal.classList.add('hidden');
        renderView();
        saveBtn.classList.remove('hidden');
    });
}

// Copia de trabajo: cerrar el modal sin aplicar no altera el orden real
let modalOrder = [];

function openColReorderModal() {
    modalOrder = headers.slice();
    populateColReorderList();
    colReorderModal.classList.remove('hidden');
}

function populateColReorderList() {
    if (!colReorderList) return;
    colReorderList.innerHTML = '';

    modalOrder.forEach((h, idx) => {
        const item = document.createElement('div');
        item.style.display = 'flex';
        item.style.alignItems = 'center';
        item.style.justifyContent = 'space-between';
        item.style.padding = '0.5rem 0.75rem';
        item.style.background = 'var(--neutral-50)';
        item.style.border = '1px solid var(--neutral-200)';
        item.style.borderRadius = '8px';
        item.draggable = true;
        item.dataset.index = idx;

        item.innerHTML = `
            <div style="display: flex; align-items: center; gap: 0.6rem;">
                <i class="fas fa-grip-vertical" style="color: var(--neutral-400); cursor: grab;"></i>
                <span style="font-weight: 600; font-size: 0.85rem; color: var(--black);">${escapeHtml(h)}</span>
                <span style="font-size: 0.7rem; color: var(--neutral-400); background: var(--neutral-200); padding: 1px 6px; border-radius: 4px;">#${idx + 1}</span>
            </div>
            <div style="display: flex; gap: 0.25rem;">
                <button class="btn-icon" onclick="moveColInModal(${idx}, -1)" ${idx === 0 ? 'disabled style="opacity:0.3;"' : ''} title="Subir">
                    <i class="fas fa-chevron-up"></i>
                </button>
                <button class="btn-icon" onclick="moveColInModal(${idx}, 1)" ${idx === modalOrder.length - 1 ? 'disabled style="opacity:0.3;"' : ''} title="Bajar">
                    <i class="fas fa-chevron-down"></i>
                </button>
            </div>
        `;

        // Drag in modal list
        item.ondragstart = (e) => e.dataTransfer.setData('col-modal-idx', idx);
        item.ondragover = (e) => e.preventDefault();
        item.ondrop = (e) => {
            const from = parseInt(e.dataTransfer.getData('col-modal-idx'));
            if (!isNaN(from)) {
                const moved = modalOrder.splice(from, 1)[0];
                modalOrder.splice(idx, 0, moved);
                populateColReorderList();
            }
        };

        colReorderList.appendChild(item);
    });
}

window.moveColInModal = (idx, direction) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= modalOrder.length) return;
    const moved = modalOrder.splice(idx, 1)[0];
    modalOrder.splice(targetIdx, 0, moved);
    populateColReorderList();
};

// ==============================================================================
// 7. Requirement 5: Data & Row Numbering Rendering
// ==============================================================================
function renderView() {
    if (viewMode === 'table') {
        renderTable();
    } else {
        renderCards();
    }
}

async function renderTable() {
    const filtered = getProcessedData();
    tableStats.textContent = `Visualizando ${filtered.length} de ${data.length} filas | ${headers.length} columnas`;

    const showRowNumbers = localStorage.getItem('minixml_showRowNumbers') !== 'false';

    const tableDensity = pick(localStorage.getItem('minixml_tableDensity'), ALLOWED_DENSITY, 'normal');
    const wrapper = document.querySelector('.table-wrapper');
    wrapper.innerHTML = `
        <table id="xmlTable" class="density-${tableDensity}">
            <thead><tr id="tableHeaders"></tr></thead>
            <tbody id="tableBody"></tbody>
        </table>
    `;
    const thead = wrapper.querySelector('#tableHeaders');
    const tbody = wrapper.querySelector('#tableBody');

    // Drag handle for admin row reorder
    if (isAdmin) {
        const thAdmin = document.createElement('th');
        thAdmin.style.width = '35px';
        thead.appendChild(thAdmin);
    }

    // Row Numbering Column (#)
    if (showRowNumbers) {
        const thNum = document.createElement('th');
        thNum.className = 'col-num';
        thNum.title = 'Número de fila correlativo';
        thNum.textContent = '#';
        thead.appendChild(thNum);
    }

    // Dynamic Columns with Move Controls and Drag & Drop (Requirement 3)
    headers.forEach((header, index) => {
        const th = document.createElement('th');
        th.draggable = true;
        th.dataset.index = index;

        // Header move buttons & content
        th.innerHTML = `
            <div class="col-header-wrap" draggable="false">
                <button class="col-move-btn" onclick="moveColLeft(${index})" title="Mover columna a la izquierda" ${index === 0 ? 'style="visibility:hidden;"' : ''}>
                    <i class="fas fa-chevron-left"></i>
                </button>

                <div class="col-title-text" data-col="${escapeHtml(header)}" onclick="handleSort(this.dataset.col)" title="Clic para ordenar">
                    <span style="font-weight: 700;">${escapeHtml(header)}</span>
                    ${sortConfig.key === header ? `<i class="fas fa-sort-${sortConfig.direction === 'asc' ? 'up' : 'down'}" style="color: var(--purple-600);"></i>` : '<i class="fas fa-sort" style="opacity: 0.3;"></i>'}
                </div>

                <div style="display: flex; align-items: center; gap: 2px;">
                    ${isAdmin ? `
                        <button class="col-delete" data-col="${escapeHtml(header)}" onclick="openColConfig(this.dataset.col)" title="Configurar Tipo"><i class="fas fa-cog"></i></button>
                        <button class="col-delete" data-col="${escapeHtml(header)}" onclick="deleteColumn(this.dataset.col)" title="Eliminar Columna"><i class="fas fa-times"></i></button>
                    ` : ''}
                    <button class="col-move-btn" onclick="moveColRight(${index})" title="Mover columna a la derecha" ${index === headers.length - 1 ? 'style="visibility:hidden;"' : ''}>
                        <i class="fas fa-chevron-right"></i>
                    </button>
                </div>
            </div>
        `;

        // Drag and drop events on headers
        th.ondragstart = (e) => {
            e.dataTransfer.setData('col-index', index);
            th.classList.add('col-dragging');
        };
        th.ondragend = () => {
            th.classList.remove('col-dragging');
        };
        th.ondragover = (e) => {
            e.preventDefault();
            th.style.borderLeft = '3px solid var(--purple-600)';
        };
        th.ondragleave = () => {
            th.style.borderLeft = '';
        };
        th.ondrop = (e) => {
            e.preventDefault();
            th.style.borderLeft = '';
            const from = e.dataTransfer.getData('col-index');
            if (from !== '') reorderColumns(parseInt(from), index);
        };

        thead.appendChild(th);
    });

    if (isAdmin) {
        const thActions = document.createElement('th');
        thActions.style.width = '40px';
        thead.appendChild(thActions);
    }

    // Info Column (Relational)
    const thInfo = document.createElement('th');
    thInfo.style.width = '40px';
    thInfo.title = 'Detalles vinculados';
    thead.appendChild(thInfo);

    // Table Body Rows
    filtered.forEach((row, rowIndex) => {
        const tr = document.createElement('tr');
        const actualIndex = data.indexOf(row);

        // Row Drag Handle (Admin)
        if (isAdmin) {
            const tdDrag = document.createElement('td');
            tdDrag.innerHTML = '<i class="fas fa-grip-lines" style="opacity: 0.3; cursor: grab;"></i>';
            tr.appendChild(tdDrag);
            tr.draggable = true;
            tr.ondragstart = (e) => e.dataTransfer.setData('row-index', actualIndex);
            tr.ondragover = (e) => e.preventDefault();
            tr.ondrop = (e) => {
                const from = e.dataTransfer.getData('row-index');
                if (from !== '') reorderRows(parseInt(from), actualIndex);
            };
        }

        // Fixed Row Number (#) (Requirement 5)
        if (showRowNumbers) {
            const tdNum = document.createElement('td');
            tdNum.className = 'cell-num';
            tdNum.textContent = rowIndex + 1;
            tr.appendChild(tdNum);
        }

        // Cells
        headers.forEach(header => {
            const td = document.createElement('td');
            const pos = row._pos || pick(localStorage.getItem('minixml_defaultPos'), ALLOWED_POS, 'center');
            td.innerHTML = renderCell(actualIndex, header, row[header], pos);
            tr.appendChild(td);
        });

        // Delete Row (Admin)
        if (isAdmin) {
            const tdAction = document.createElement('td');
            tdAction.style.textAlign = 'right';
            tdAction.innerHTML = `<button class="row-delete" onclick="deleteRow(${actualIndex})" title="Eliminar fila"><i class="fas fa-trash"></i></button>`;
            tr.appendChild(tdAction);
        }

        // Relational Info Button
        const tdInfo = document.createElement('td');
        tdInfo.innerHTML = `<button class="btn-info" onclick="openRelationalInfo(${actualIndex})" title="Ver detalles vinculados"><i class="fas fa-info-circle"></i></button>`;
        tr.appendChild(tdInfo);

        tbody.appendChild(tr);
    });

    await loadLocalImages();
    tableHeaders = thead;
    tableBody = tbody;
}

// Render Cards View
async function renderCards() {
    const filtered = getProcessedData();
    tableStats.textContent = `Visualizando ${filtered.length} de ${data.length} tarjetas`;

    const wrapper = document.querySelector('.table-wrapper');
    wrapper.innerHTML = '<div class="data-card-grid"></div>';
    const grid = wrapper.querySelector('.data-card-grid');

    const showRowNumbers = localStorage.getItem('minixml_showRowNumbers') !== 'false';

    filtered.forEach((row, rowIndex) => {
        const actualIndex = data.indexOf(row);
        const card = document.createElement('div');
        card.className = 'data-card';

        // Detect image headers
        const imageHeaders = headers.filter(h => {
            const config = columnConfigs[h] || { type: 'text' };
            return config.type === 'image' || isImageUrl(row[h]);
        });
        const otherHeaders = headers.filter(h => !imageHeaders.includes(h));

        // Sort so descriptions come last
        otherHeaders.sort((a, b) => {
            const aDesc = isDescriptionField(a);
            const bDesc = isDescriptionField(b);
            if (aDesc && !bDesc) return 1;
            if (!aDesc && bDesc) return -1;
            return 0;
        });

        let html = '';

        // Image section
        if (imageHeaders.length > 0) {
            html += `<div class="data-card-image-wrapper">`;
            imageHeaders.forEach(h => {
                const fit = pick(row._fit || localStorage.getItem('minixml_defaultFit'), ALLOWED_FITS, 'contain');
                const pos = pick(row._pos || localStorage.getItem('minixml_defaultPos'), ALLOWED_POS, 'center');
                const cell = renderCell(actualIndex, h, row[h], pos);

                html += `
                    <div class="image-with-controls ${fit}" style="--obj-pos: ${pos}">
                        <div class="img-click-area" data-src="${escapeHtml(row[h])}" onclick="openLightbox(this.dataset.src, '${fit}', '${pos}')" title="Ampliar">
                            ${cell}
                        </div>
                        <div class="img-controls-overlay">
                            <button class="img-fit-toggle" onclick="toggleImageFit(${actualIndex})" title="Alternar Ajuste">
                                <i class="fas ${fit === 'contain' ? 'fa-expand' : 'fa-compress'}"></i>
                            </button>
                            <button class="img-pos-toggle" onclick="toggleImagePos(${actualIndex})" title="Cambiar Enfoque">
                                <i class="fas fa-crosshairs"></i>
                            </button>
                        </div>
                    </div>
                `;
            });
            html += `</div>`;
        } else {
            html += `<div class="data-card-image-wrapper" style="display: flex; align-items: center; justify-content: center; color: var(--neutral-300);">
                        <i class="fas fa-image" style="font-size: 3rem;"></i>
                    </div>`;
        }

        html += `<div class="data-card-body">`;

        // Card Title Logic
        let titleKey = localStorage.getItem('minixml_titleKey');
        if (!titleKey || !headers.includes(titleKey)) {
            titleKey = headers.includes('titulo') ? 'titulo' : headers[0];
        }
        if (titleKey && row[titleKey]) {
            html += `<h3 class="data-card-title">${escapeHtml(row[titleKey])}</h3>`;
        }

        // Row ID & Row Number Badge
        html += `<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
                    <div class="data-row-id">ID: ${escapeHtml(row.id)}</div>
                    ${showRowNumbers ? `<div style="font-size: 0.7rem; font-weight: 700; color: var(--purple-700); background: var(--purple-50); padding: 2px 8px; border-radius: 6px;">#${rowIndex + 1}</div>` : ''}
                 </div>`;

        html += `<div class="data-card-fields-container">`;
        otherHeaders.forEach(header => {
            const isDesc = isDescriptionField(header);
            html += `
                <div class="data-field ${isDesc ? 'description-field' : ''}">
                    <label>${escapeHtml(header)}</label>
                    <div class="data-field-content ${isDesc ? 'data-field-description' : ''}">${renderCell(actualIndex, header, row[header])}</div>
                </div>
            `;
        });
        html += `</div></div>`;

        // Actions
        html += `
            <div class="data-card-actions">
                ${isAdmin ? `<button class="btn-card-action btn-card-delete" onclick="deleteRow(${actualIndex})" title="Eliminar"><i class="fas fa-trash"></i></button>` : ''}
                <button class="btn-card-action btn-card-info" style="opacity: 1;" onclick="openRelationalInfo(${actualIndex})" title="Info Relacionada"><i class="fas fa-info-circle"></i></button>
            </div>
        `;

        card.innerHTML = html;
        grid.appendChild(card);
    });

    await loadLocalImages();
}

// Helpers for cell rendering
function isImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const clean = url.trim().toLowerCase();
    return clean.match(/\.(jpeg|jpg|gif|png|webp|svg|bmp|ico)$/i) != null || (clean.startsWith('http') && (clean.includes('image') || clean.includes('img') || clean.includes('poster') || clean.includes('caratula') || clean.includes('portada')));
}

function isDescriptionField(name) {
    if (!name) return false;
    const config = columnConfigs[name];
    return (config && config.type === 'description') || name.toLowerCase().includes('desc') || name.toLowerCase().includes('sinopsis') || name.toLowerCase().includes('resumen') || name.toLowerCase().includes('notas');
}

function isYouTubeField(name) {
    if (!name) return false;
    const config = columnConfigs[name];
    return (config && config.type === 'youtube') || name.toLowerCase().includes('youtube') || name.toLowerCase().includes('trailer') || name.toLowerCase().includes('video');
}

function getYouTubeId(url) {
    if (!url || typeof url !== 'string') return null;
    const regExp = /(?:youtu\.be\/|youtube\.com\/(?:v\/|embed\/|shorts\/|watch\?(?:[^#]*&)?v=))([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/;
    const match = url.match(regExp);
    return match ? match[1] : null;
}

function isWebLink(val) {
    if (!val || typeof val !== 'string') return false;
    const clean = val.trim().toLowerCase();
    if (clean.startsWith('http://') || clean.startsWith('https://')) return true;
    if (/\s/.test(clean)) return false; // una frase con ".com" dentro no es un enlace
    return clean.startsWith('www.') || 
           clean.includes('.com') || clean.includes('.org') || clean.includes('.net') || 
           clean.includes('.es') || clean.includes('.io') || clean.includes('.fandom.com');
}

function isLinkTag(tag) {
    if (!tag) return false;
    const clean = tag.trim().toLowerCase();
    return ['enlace', 'link', 'url', 'web', 'sitio', 'pagina', 'website', 'wiki', 'wikipedia', 'fuente', 'trailer', 'video', 'imdb', 'github', 'docs', 'comunidad', 'tienda', 'store'].some(k => clean.includes(k));
}

function normalizeUrl(val) {
    if (!val || typeof val !== 'string') return '';
    let trimmed = val.trim();
    if (trimmed.startsWith('//')) return 'https:' + trimmed;
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
    return 'https://' + trimmed;
}

function getDomainFromUrl(url) {
    try {
        const parsed = new URL(url.startsWith('http') ? url : 'https://' + url);
        return parsed.hostname.replace(/^www\./, '');
    } catch(e) {
        return url;
    }
}

function getLinkIcon(url, label) {
    const lower = (url + ' ' + (label || '')).toLowerCase();
    if (lower.includes('youtube') || lower.includes('youtu.be')) return 'fab fa-youtube';
    if (lower.includes('wikipedia') || lower.includes('wiki') || lower.includes('fandom')) return 'fab fa-wikipedia-w';
    if (lower.includes('github')) return 'fab fa-github';
    if (lower.includes('twitter') || lower.includes('x.com')) return 'fab fa-x-twitter';
    if (lower.includes('reddit')) return 'fab fa-reddit-alien';
    if (lower.includes('steam') || lower.includes('steampowered')) return 'fab fa-steam';
    if (lower.includes('nintendo')) return 'fas fa-gamepad';
    if (lower.includes('tienda') || lower.includes('store') || lower.includes('shop')) return 'fas fa-shopping-cart';
    if (lower.includes('comunidad') || lower.includes('forum')) return 'fas fa-comments';
    return 'fas fa-globe';
}

function linkifyText(text) {
    if (!text || typeof text !== 'string') return '';
    const escaped = escapeHtml(text);
    const urlPattern = /(https?:\/\/[^\s<"']+|www\.[^\s<"']+)/gi;
    return escaped.replace(urlPattern, (matched) => {
        const href = matched.startsWith('http') ? matched : 'https://' + matched;
        return `<a href="${href}" target="_blank" rel="noopener noreferrer" style="color: var(--purple-600); text-decoration: underline; font-weight: 500; word-break: break-all;"><i class="fas fa-external-link-alt" style="font-size: 0.7rem; margin-right: 3px;"></i>${matched}</a>`;
    });
}

function renderCell(actualIndex, header, value, pos) {
    pos = pick(pos || localStorage.getItem('minixml_defaultPos'), ALLOWED_POS, 'center');
    const config = columnConfigs[header] || { type: 'text' };
    const safeValue = (value === undefined || value === null) ? '' : String(value);
    const escValue = escapeHtml(safeValue);
    const escHeaderArg = escapeHtml(header.replace(/\\/g, '\\\\').replace(/'/g, "\\'"));

    const isImg = config.type === 'image' || isImageUrl(safeValue);
    const isDesc = isDescriptionField(header);
    const isYT = isYouTubeField(header);
    const isLink = config.type === 'link' || isLinkTag(header) || (isWebLink(safeValue) && !isImg && !isYT);
    const ytId = isYT ? getYouTubeId(safeValue) : null;
    const hrefValue = escapeHtml(safeHttpUrl(safeValue));

    if (isAdmin) {
        if (config.type === 'select' && Array.isArray(config.options)) {
            const opts = config.options.includes(safeValue) || safeValue === '' ? config.options : [safeValue, ...config.options];
            const optionsHtml = opts.map(opt => `<option value="${escapeHtml(opt)}" ${opt === safeValue ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('');
            return `<select class="cell-select" onchange="updateCell(${actualIndex}, '${escHeaderArg}', this.value)">${optionsHtml}</select>`;
        }

        return `
            <div style="width: 100%;">
                <input type="text" class="cell-input" value="${escValue}" onclick="event.stopPropagation()" oninput="updateCell(${actualIndex}, '${escHeaderArg}', this.value)">
                ${isImg && safeValue ? `<img class="img-preview local-img-pending" data-local-path="${escValue}" style="object-position: ${pos}">` : ''}
                ${isLink && safeValue && hrefValue ? `<a href="${hrefValue}" target="_blank" rel="noopener noreferrer" class="cell-link" style="font-size: 0.75rem; color: var(--purple-600);"><i class="fas fa-external-link-alt"></i> ${escapeHtml(getDomainFromUrl(safeValue) || 'Visitar')}</a>` : ''}
                ${isYT && safeValue ? `<div style="font-size: 0.7rem; color: #ff0000; margin-top: 0.25rem;"><i class="fab fa-youtube"></i> Vídeo: ${escapeHtml(ytId || safeValue)}</div>` : ''}
                ${isDesc && !isImg && !isLink ? `<div class="cell-description">${escValue}</div>` : ''}
            </div>
        `;
    } else {
        if (isImg && safeValue) {
            return `<img class="img-preview local-img-pending" data-local-path="${escValue}" style="object-position: ${pos}">`;
        }
        // Los vídeos de YouTube se comprueban antes que los enlaces genéricos
        // (columnas como "trailer" o "video" también cumplen isLinkTag)
        if (isYT && safeValue && ytId) {
            return `
                <div class="yt-cell-preview" style="display: flex; flex-direction: column; gap: 4px; align-items: center;">
                    <div style="position: relative; width: 80px; height: 45px; border-radius: 4px; overflow: hidden; background: #000; border: 1px solid var(--neutral-200);">
                        <img src="https://img.youtube.com/vi/${ytId}/mqdefault.jpg" style="width: 100%; height: 100%; object-fit: cover;">
                        <div style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); color: white; text-shadow: 0 0 4px rgba(0,0,0,0.5); font-size: 0.8rem;">
                            <i class="fab fa-youtube"></i>
                        </div>
                    </div>
                    <a href="https://youtube.com/watch?v=${ytId}" target="_blank" rel="noopener noreferrer" class="cell-link" style="color: #ff0000; font-size: 0.65rem; font-weight: 700;">VER VÍDEO</a>
                </div>
            `;
        }
        if ((isLink || isYT) && safeValue) {
            if (!hrefValue) return `<span>${escValue}</span>`;
            const iconClass = isYT ? 'fab fa-youtube' : getLinkIcon(safeValue, header);
            const color = isYT ? '#ff0000' : 'var(--purple-600)';
            return `<a href="${hrefValue}" target="_blank" rel="noopener noreferrer" class="cell-link" style="color: ${color};"><i class="${iconClass}"></i> ${escapeHtml(getDomainFromUrl(safeValue) || 'Enlace')}</a>`;
        }
        if (isDesc) {
            return `<div class="cell-description">${escValue}</div>`;
        }
        return `<span>${escValue}</span>`;
    }
}

// ==============================================================================
// 8. Requirement 2: Functional XML Download
// ==============================================================================
function buildXmlString() {
    let xmlContent = `<?xml version="1.0" encoding="UTF-8"?>\n<${isValidXmlName(rootTag) ? rootTag : 'root'}>\n`;

    // Save column configs if present
    if (Object.keys(columnConfigs).length > 0) {
        xmlContent += `  <config>${escapeXml(JSON.stringify(columnConfigs))}</config>\n`;
    }

    data.forEach(row => {
        const fit = pick(row._fit || localStorage.getItem('minixml_defaultFit'), ALLOWED_FITS, 'contain');
        const pos = pick(row._pos || localStorage.getItem('minixml_defaultPos'), ALLOWED_POS, 'center');
        // Cada fila conserva su etiqueta original (los archivos pueden mezclar etiquetas distintas)
        const tag = isValidXmlName(row._tag || '') ? row._tag : (isValidXmlName(itemTag) ? itemTag : 'item');
        xmlContent += `  <${tag} id="${escapeXml(row.id)}" fit="${fit}" pos="${pos}">\n`;
        headers.forEach(h => {
            const val = row[h] === undefined || row[h] === null ? '' : row[h];
            xmlContent += `    <${h}>${escapeXml(val)}</${h}>\n`;
        });
        xmlContent += `  </${tag}>\n`;
    });

    xmlContent += `</${isValidXmlName(rootTag) ? rootTag : 'root'}>\n`;
    return xmlContent;
}

function escapeXml(unsafe) {
    // Se eliminan los caracteres de control que XML 1.0 no permite (rompen el archivo al releerlo)
    return String(unsafe).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[<>&"']/g, function (c) {
        switch (c) {
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '&': return '&amp;';
            case '"': return '&quot;';
            case "'": return '&apos;';
        }
    });
}

function downloadXmlFile() {
    try {
        const xmlContent = buildXmlString();
        const blob = new Blob([xmlContent], { type: 'application/xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename || 'documento.xml';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast(`Descargando "${filename || 'documento.xml'}"`, 'info');
    } catch (err) {
        console.error('Error generating download:', err);
        showToast('Hubo un error al preparar la descarga del archivo XML.', 'error');
    }
}

async function saveChanges() {
    const xmlContent = buildXmlString();

    try {
        if (!directoryHandle) directoryHandle = await loadDirectoryHandle();
        if (directoryHandle) {
            if (await directoryHandle.queryPermission({ mode: 'readwrite' }) !== 'granted' &&
                await directoryHandle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
                throw new Error('Permiso de escritura denegado');
            }
            const fileHandle = await directoryHandle.getFileHandle(filename, { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(xmlContent);
            await writable.close();
            showToast('¡Cambios guardados con éxito en tu archivo local!', 'success');
            saveBtn.classList.add('hidden');
        } else {
            // If no folder is linked, prompt download of the modified file
            downloadXmlFile();
            saveBtn.classList.add('hidden');
        }
    } catch (err) {
        console.error('Error saving:', err);
        showToast('No se pudo guardar en la carpeta vinculada; se descarga el archivo en su lugar.', 'error');
        // Fallback: trigger download
        downloadXmlFile();
        saveBtn.classList.add('hidden');
    }
}

// ==============================================================================
// 9. Relational Information Modal (Requirement 4 Integration)
// ==============================================================================
let relations = [];

function loadRelations() {
    const saved = localStorage.getItem('minixml_relations');
    if (saved) {
        try { relations = JSON.parse(saved); } catch(e) { relations = []; }
        if (!Array.isArray(relations)) relations = [];
        relations = relations.filter(r => r && typeof r.targetFile === 'string' && typeof r.localKey === 'string' && typeof r.remoteKey === 'string');
    } else {
        relations = [
            {
                targetFile: 'DetallesJuegos.xml',
                localKey: 'titulo',
                remoteKey: 'titulo',
                description: 'Enlaces oficiales, wikis, guías y tiendas de cada juego'
            }
        ];
        localStorage.setItem('minixml_relations', JSON.stringify(relations));
    }
}

function renderRelationsListInOptions() {
    if (!relationsList) return;
    relationsList.innerHTML = '';

    if (relations.length === 0) {
        relationsList.innerHTML = '<p style="font-size: 0.75rem; color: var(--neutral-400); text-align: center; padding: 0.5rem;">No hay uniones configuradas.</p>';
        return;
    }

    relations.forEach((rel) => {
        const div = document.createElement('div');
        div.style.background = 'var(--neutral-50)';
        div.style.padding = '0.5rem 0.75rem';
        div.style.borderRadius = '8px';
        div.style.border = '1px solid var(--neutral-200)';
        div.style.display = 'flex';
        div.style.justifyContent = 'space-between';
        div.style.alignItems = 'center';
        div.style.gap = '0.5rem';

        div.innerHTML = `
            <div>
                <div style="font-size: 0.75rem; font-weight: 700; color: var(--black); display: flex; align-items: center; gap: 0.35rem;">
                    <i class="fas fa-file-code" style="color: var(--purple-600);"></i>
                    <span>${escapeHtml(rel.targetFile)}</span>
                </div>
                <div style="font-size: 0.65rem; color: var(--neutral-500);">
                    ${escapeHtml(rel.localKey)} &rarr; ${escapeHtml(rel.remoteKey)}
                </div>
            </div>
            <a href="view.html?file=${encodeURIComponent(rel.targetFile)}" target="_blank" class="btn-secondary" style="font-size: 0.7rem; padding: 2px 7px; text-decoration: none; display: inline-flex; align-items: center; gap: 4px; border-radius: 5px; background: white; border: 1px solid var(--purple-200); color: var(--purple-700);" title="Abrir ${escapeHtml(rel.targetFile)} en visor">
                <i class="fas fa-external-link-alt" style="font-size: 0.65rem;"></i> Abrir
            </a>
        `;
        relationsList.appendChild(div);
    });
}

window.openRelationalInfo = async (index) => {
    if (!infoModal || !infoModalBody) return;

    if (relations.length === 0) {
        showToast('No tienes relaciones configuradas. Ve a la página de Configuración para unir este documento con otros archivos XML.', 'info');
        return;
    }

    infoModalBody.innerHTML = '<div style="text-align:center; padding:2rem;"><i class="fas fa-spinner fa-spin" style="color: var(--purple-600); font-size: 2rem;"></i><p style="margin-top: 1rem; color: var(--neutral-500);">Buscando coincidencias relacionales...</p></div>';
    infoModal.classList.remove('hidden');

    try {
        if (!directoryHandle) directoryHandle = await loadDirectoryHandle();

        let combinedHtml = '';
        let foundAny = false;

        for (const rel of relations) {
            const { targetFile, localKey: rawLocalKey, remoteKey: rawRemoteKey } = rel;
            if (!isSafeFilename(targetFile)) continue;
            const localKey = Object.keys(data[index]).find(k => k.toLowerCase() === rawLocalKey.toLowerCase()) || rawLocalKey;
            const keyValue = data[index][localKey];

            if (keyValue === undefined || keyValue === null || keyValue === "") continue;
            const targetValueStr = keyValue.toString().trim().toLowerCase();

            try {
                let xmlText = '';
                if (directoryHandle) {
                    try {
                        const fileHandle = await directoryHandle.getFileHandle(targetFile);
                        const file = await fileHandle.getFile();
                        xmlText = await file.text();
                    } catch(e) {}
                }

                if (!xmlText) {
                    const sampleRes = await fetch(`XMLs/${encodeURIComponent(targetFile)}`);
                    if (sampleRes.ok) xmlText = await sampleRes.text();
                }

                if (!xmlText) continue;

                const parser = new DOMParser();
                const xmlDoc = parser.parseFromString(xmlText, "text/xml");
                if (xmlDoc.getElementsByTagName("parsererror").length > 0) continue;

                const items = xmlDoc.documentElement.children;
                let match = null;

                for (let item of items) {
                    if (item.tagName === 'config') continue;

                    let matchValue = item.getAttribute(rawRemoteKey);
                    if (!matchValue) {
                        for (let child of item.children) {
                            if (child.tagName.toLowerCase() === rawRemoteKey.toLowerCase()) {
                                matchValue = child.textContent;
                                break;
                            }
                        }
                    }

                    if (matchValue && matchValue.trim().toLowerCase() === targetValueStr) {
                        match = item;
                        break;
                    }
                }

                if (match) {
                    foundAny = true;
                    let bannerImg = null;
                    let youtubeId = null;
                    const fields = [];
                    const linkItems = [];

                    for (let child of match.children) {
                        if (child.tagName === 'config') continue;
                        const label = child.tagName;
                        const value = (child.textContent || '').trim();
                        if (!value) continue;

                        const ytId = getYouTubeId(value);
                        const isYT = isYouTubeField(label) || !!ytId;
                        const isImg = isImageUrl(value) || label.toLowerCase().includes('banner') || label.toLowerCase().includes('cartelera');
                        const isWeb = isWebLink(value) || isLinkTag(label);

                        if (isYT) {
                            if (!youtubeId && ytId) youtubeId = ytId;
                            const fullYtUrl = ytId ? `https://www.youtube.com/watch?v=${ytId}` : safeHttpUrl(value);
                            if (fullYtUrl) linkItems.push({
                                label,
                                url: fullYtUrl,
                                type: 'youtube',
                                icon: 'fab fa-youtube',
                                title: 'Ver en YouTube'
                            });
                        } else if (isWeb && !isImg) {
                            const normalized = safeHttpUrl(value);
                            if (normalized) linkItems.push({
                                label,
                                url: normalized,
                                type: 'web',
                                icon: getLinkIcon(normalized, label),
                                title: getDomainFromUrl(normalized) || 'Abrir enlace'
                            });
                        }

                        if (!bannerImg && isImg) {
                            bannerImg = value;
                        }

                        fields.push({ label, value, isYT, isImg, isWeb, ytId });
                    }

                    combinedHtml += `
                        <div class="relation-result-block" style="margin-bottom: 2rem; border: 1px solid var(--purple-200); border-radius: 16px; overflow: hidden; background: var(--white); box-shadow: var(--shadow);">
                            <div style="background: linear-gradient(135deg, var(--purple-50) 0%, #ede9fe 100%); padding: 0.85rem 1.25rem; border-bottom: 1px solid var(--purple-200); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
                                <div style="display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap;">
                                    <span style="font-weight: 700; font-size: 0.95rem; color: var(--purple-900); display: flex; align-items: center; gap: 0.4rem;">
                                        <i class="fas fa-file-code" style="color: var(--purple-600);"></i> ${escapeHtml(targetFile)}
                                    </span>
                                    <a href="view.html?file=${encodeURIComponent(targetFile)}" target="_blank" rel="noopener noreferrer" class="rel-open-file-btn" style="font-size: 0.75rem; padding: 4px 10px; border-radius: 6px; text-decoration: none; display: inline-flex; align-items: center; gap: 5px; font-weight: 600; background: white; border: 1px solid var(--purple-300); color: var(--purple-700); box-shadow: var(--shadow-sm);" title="Abrir ${escapeHtml(targetFile)} en una nueva pestaña del visor">
                                        <i class="fas fa-external-link-alt" style="font-size: 0.7rem;"></i> Abrir Archivo XML
                                    </a>
                                </div>
                                <div style="display: flex; align-items: center; gap: 0.5rem;">
                                    <span style="font-size: 0.75rem; color: var(--purple-800); background: rgba(255,255,255,0.85); padding: 3px 10px; border-radius: 6px; border: 1px solid var(--purple-200); font-family: monospace;">
                                        <i class="fas fa-link" style="margin-right: 4px; color: var(--purple-500);"></i>${escapeHtml(rawRemoteKey)} = <strong>${escapeHtml(keyValue)}</strong>
                                    </span>
                                </div>
                            </div>
                    `;

                    if (bannerImg) {
                        combinedHtml += `
                            <div class="relational-banner-wrapper" style="margin: 0; width: 100%; max-height: 320px; overflow: hidden; position: relative; background: #000; text-align: center;">
                                <img class="local-img-pending" data-local-path="${escapeHtml(bannerImg)}" style="max-height: 320px; width: 100%; object-fit: contain; cursor: zoom-in;" onclick="openLightbox(this.dataset.localPath, 'contain', 'center')" alt="Banner">
                            </div>
                        `;
                    } else if (youtubeId) {
                        combinedHtml += `
                            <div style="position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden; background: #000;">
                                <iframe style="position: absolute; top:0; left: 0; width: 100%; height: 100%; border: 0;"
                                        src="https://www.youtube.com/embed/${youtubeId}" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
                            </div>
                            <div style="background: #18181b; padding: 0.5rem 1.25rem; display: flex; justify-content: flex-end; align-items: center;">
                                <a href="https://www.youtube.com/watch?v=${youtubeId}" target="_blank" rel="noopener noreferrer" style="color: #ef4444; font-size: 0.75rem; font-weight: 600; text-decoration: none; display: inline-flex; align-items: center; gap: 5px;">
                                    <i class="fab fa-youtube"></i> Abrir vídeo directamente en YouTube <i class="fas fa-external-link-alt" style="font-size: 0.65rem;"></i>
                                </a>
                            </div>
                        `;
                    }

                    if (linkItems.length > 0) {
                        combinedHtml += `
                            <div class="relational-links-bar" style="background: #faf5ff; padding: 0.85rem 1.25rem; border-bottom: 1px solid var(--purple-200); display: flex; align-items: center; flex-wrap: wrap; gap: 0.6rem;">
                                <span style="font-size: 0.75rem; font-weight: 700; color: var(--purple-900); text-transform: uppercase; letter-spacing: 0.04em; display: inline-flex; align-items: center; gap: 6px; margin-right: 0.25rem;">
                                    <i class="fas fa-link" style="color: var(--purple-600);"></i> Enlaces Vinculados (${linkItems.length}):
                                </span>
                                <div style="display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center;">
                                    ${linkItems.map(item => `
                                         <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="rel-link-badge ${item.type}" title="${escapeHtml(item.url)}" style="display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 8px; font-size: 0.8rem; font-weight: 600; text-decoration: none; ${item.type === 'youtube' ? 'background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5;' : 'background: white; color: var(--purple-700); border: 1px solid var(--purple-300); box-shadow: 0 1px 2px rgba(0,0,0,0.05);'}">
                                            <i class="${item.icon}"></i>
                                            <span>${escapeHtml(item.label)}: ${escapeHtml(item.title)}</span>
                                            <i class="fas fa-arrow-up-right-from-square" style="font-size: 0.65rem; opacity: 0.6;"></i>
                                        </a>
                                    `).join('')}
                                </div>
                            </div>
                        `;
                    }

                    combinedHtml += '<div class="relational-info-grid" style="padding: 1.25rem; display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 1rem;">';
                    fields.forEach(f => {
                        let renderedVal = '';
                        if (f.isYT) {
                            const ytUrl = f.ytId ? `https://www.youtube.com/watch?v=${f.ytId}` : safeHttpUrl(f.value);
                            renderedVal = !ytUrl ? `<div style="font-size: 0.85rem;">${escapeHtml(f.value)}</div>` : `
                                <div style="display: flex; flex-direction: column; gap: 6px;">
                                     <a href="${escapeHtml(ytUrl)}" target="_blank" rel="noopener noreferrer" class="rel-btn-action" style="display: inline-flex; align-items: center; gap: 8px; color: #b91c1c; background: #fee2e2; border: 1px solid #fca5a5; padding: 6px 12px; border-radius: 8px; font-size: 0.82rem; font-weight: 600; text-decoration: none; width: fit-content;">
                                        <i class="fab fa-youtube" style="color: #dc2626; font-size: 1rem;"></i>
                                        <span>Ver vídeo en YouTube</span>
                                        <i class="fas fa-external-link-alt" style="font-size: 0.65rem; opacity: 0.7;"></i>
                                    </a>
                                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 0.72rem; color: var(--neutral-500);">
                                        <span style="font-family: monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(f.value)}</span>
                                        <button type="button" class="btn-copy-link" data-url="${escapeHtml(ytUrl)}" onclick="navigator.clipboard.writeText(this.dataset.url).then(() => showToast('Enlace copiado al portapapeles', 'info'))" title="Copiar enlace" style="border: none; background: transparent; cursor: pointer; color: var(--neutral-400); padding: 2px 4px;">
                                            <i class="fas fa-copy"></i>
                                        </button>
                                    </div>
                                </div>
                            `;
                        } else if (f.isWeb && !f.isImg) {
                            const normalizedUrl = safeHttpUrl(f.value);
                            const iconClass = getLinkIcon(normalizedUrl, f.label);
                            const domainLabel = getDomainFromUrl(normalizedUrl);
                            renderedVal = !normalizedUrl ? `<div style="font-size: 0.85rem;">${escapeHtml(f.value)}</div>` : `
                                <div style="display: flex; flex-direction: column; gap: 6px;">
                                     <a href="${escapeHtml(normalizedUrl)}" target="_blank" rel="noopener noreferrer" class="rel-btn-action" style="display: inline-flex; align-items: center; gap: 8px; color: var(--purple-700); background: var(--purple-50); border: 1px solid var(--purple-200); padding: 6px 12px; border-radius: 8px; font-size: 0.82rem; font-weight: 600; text-decoration: none; width: fit-content;">
                                        <i class="${iconClass}" style="color: var(--purple-600);"></i>
                                        <span style="max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(domainLabel || 'Abrir enlace')}</span>
                                        <i class="fas fa-external-link-alt" style="font-size: 0.65rem; opacity: 0.7;"></i>
                                    </a>
                                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 0.72rem; color: var(--neutral-500);">
                                        <span style="font-family: monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(f.value)}</span>
                                        <button type="button" class="btn-copy-link" data-url="${escapeHtml(normalizedUrl)}" onclick="navigator.clipboard.writeText(this.dataset.url).then(() => showToast('Enlace copiado al portapapeles', 'info'))" title="Copiar enlace" style="border: none; background: transparent; cursor: pointer; color: var(--neutral-400); padding: 2px 4px;">
                                            <i class="fas fa-copy"></i>
                                        </button>
                                    </div>
                                </div>
                            `;
                        } else if (f.isImg) {
                            renderedVal = `
                                <div style="display: flex; align-items: center; gap: 10px;">
                                    <img class="local-img-pending" data-local-path="${escapeHtml(f.value)}" style="max-width: 100px; max-height: 80px; object-fit: cover; border-radius: 6px; border: 1px solid var(--neutral-200); cursor: zoom-in;" onclick="openLightbox(this.dataset.localPath, 'contain', 'center')" alt="${escapeHtml(f.label)}">
                                    <span style="font-size: 0.75rem; color: var(--neutral-600); word-break: break-all;">${escapeHtml(f.value)}</span>
                                </div>
                            `;
                        } else {
                            renderedVal = `<div style="font-size: 0.85rem; color: var(--black); line-height: 1.45;">${linkifyText(f.value)}</div>`;
                        }

                        combinedHtml += `
                            <div class="relational-field-card" style="background: var(--neutral-50); padding: 0.75rem 1rem; border-radius: 10px; border: 1px solid var(--neutral-200); display: flex; flex-direction: column; justify-content: space-between;">
                                <label style="font-size: 0.7rem; font-weight: 700; color: var(--purple-700); text-transform: uppercase; letter-spacing: 0.03em; margin-bottom: 0.35rem; display: flex; align-items: center; gap: 5px;">
                                    ${f.isYT ? '<i class="fab fa-youtube" style="color:#ef4444;"></i>' : (f.isWeb && !f.isImg ? '<i class="fas fa-link" style="color:var(--purple-600);"></i>' : '<i class="fas fa-tag" style="opacity: 0.4;"></i>')}
                                    ${escapeHtml(f.label)}
                                </label>
                                <div>${renderedVal}</div>
                            </div>
                        `;
                    });
                    combinedHtml += '</div></div>';
                }
            } catch(e) {
                console.warn(`Error resolving relation for ${targetFile}:`, e);
            }
        }

        if (foundAny) {
            infoModalBody.innerHTML = combinedHtml;
            await loadLocalImages();
        } else {
            infoModalBody.innerHTML = `
                <div style="text-align:center; padding:3rem; color: var(--neutral-500);">
                    <i class="fas fa-search" style="font-size: 2.5rem; margin-bottom: 1rem; color: var(--neutral-300);"></i>
                    <p>No se encontraron registros coincidentes en las uniones configuradas.</p>
                </div>`;
        }
    } catch(err) {
        console.error('Error opening relational info:', err);
        infoModalBody.innerHTML = `<div style="padding: 2rem; color: var(--red-500); text-align: center;">Error al procesar relaciones: ${escapeHtml(err.message)}</div>`;
    }
};

// ==============================================================================
// 10. Table Editing & Cell Updating
// ==============================================================================
window.updateCell = (actualIndex, header, value) => {
    data[actualIndex][header] = value;
    saveBtn.classList.remove('hidden');
    // If it's an image cell, reload pending images
    if (isImageUrl(value)) {
        setTimeout(loadLocalImages, 50);
    }
};

window.deleteRow = (index) => {
    const confirmDel = localStorage.getItem('minixml_confirmDelete') !== 'false';
    const executeDelete = () => {
        data.splice(index, 1);
        renderView();
        saveBtn.classList.remove('hidden');
        showToast('Fila eliminada.', 'info');
    };

    if (confirmDel) {
        showConfirm('¿Estás seguro de que quieres eliminar esta fila?', executeDelete);
    } else {
        executeDelete();
    }
};

window.deleteColumn = (colName) => {
    const confirmDel = localStorage.getItem('minixml_confirmDelete') !== 'false';
    const executeDelete = () => {
        headers = headers.filter(h => h !== colName);
        data.forEach(row => delete row[colName]);
        saveColumnOrderLocally();
        renderView();
        saveBtn.classList.remove('hidden');
        showToast(`Columna "${colName}" eliminada.`, 'info');
    };

    if (confirmDel) {
        showConfirm(`¿Estás seguro de que quieres eliminar la columna "${colName}"?`, executeDelete);
    } else {
        executeDelete();
    }
};

window.handleSort = (key) => {
    if (sortConfig.key === key) {
        sortConfig.direction = sortConfig.direction === 'asc' ? 'desc' : 'asc';
    } else {
        sortConfig.key = key;
        sortConfig.direction = 'asc';
    }
    renderView();
};

window.toggleImageFit = (index) => {
    const currentFit = pick(data[index]._fit || localStorage.getItem('minixml_defaultFit'), ALLOWED_FITS, 'contain');
    data[index]._fit = currentFit === 'contain' ? 'cover' : 'contain';
    renderView();
    saveBtn.classList.remove('hidden');
};

window.toggleImagePos = (index) => {
    const positions = ['center', 'top', 'bottom', 'left', 'right'];
    const currentPos = pick(data[index]._pos || localStorage.getItem('minixml_defaultPos'), ALLOWED_POS, 'center');
    const nextIdx = (positions.indexOf(currentPos) + 1) % positions.length;
    data[index]._pos = positions[nextIdx];
    renderView();
    saveBtn.classList.remove('hidden');
};

function reorderRows(from, to) {
    const item = data.splice(from, 1)[0];
    data.splice(to, 0, item);
    renderView();
    saveBtn.classList.remove('hidden');
}

// Lightbox
window.openLightbox = async (src, fit, pos) => {
    const resolved = await resolveImageSrc(src);
    lightboxImg.src = resolved || src;
    lightboxImg.style.objectFit = 'contain';
    lightboxModal.classList.remove('hidden');
};

if (closeLightbox) {
    closeLightbox.addEventListener('click', () => lightboxModal.classList.add('hidden'));
    lightboxModal.addEventListener('click', (e) => {
        if (e.target === lightboxModal) lightboxModal.classList.add('hidden');
    });
}

// Column Config Modal
function openColConfig(colName) {
    currentConfigCol = colName;
    const config = columnConfigs[colName] || { type: 'text', options: [] };
    colTypeSelect.value = config.type;
    colOptionsText.value = (config.options || []).join('\n');
    toggleOptionsVisibility();
    colConfigModal.classList.remove('hidden');
}

function toggleOptionsVisibility() {
    if (colTypeSelect.value === 'select') {
        selectOptionsGroup.classList.remove('hidden');
    } else {
        selectOptionsGroup.classList.add('hidden');
    }
}

colTypeSelect.addEventListener('change', toggleOptionsVisibility);
closeColModal.addEventListener('click', () => colConfigModal.classList.add('hidden'));

saveColConfigBtn.addEventListener('click', () => {
    if (!currentConfigCol) return;
    const type = colTypeSelect.value;
    const options = colOptionsText.value.split('\n').map(o => o.trim()).filter(o => o);
    columnConfigs[currentConfigCol] = { type, options };
    colConfigModal.classList.add('hidden');
    renderView();
    saveBtn.classList.remove('hidden');
});

// Admin row / col add buttons
if (addRowBtn) {
    addRowBtn.addEventListener('click', () => {
        const newRow = {
            id: `row_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            _fit: localStorage.getItem('minixml_defaultFit') || 'contain',
            _pos: localStorage.getItem('minixml_defaultPos') || 'center'
        };
        headers.forEach(h => newRow[h] = '');
        data.unshift(newRow); // Add to top
        renderView();
        saveBtn.classList.remove('hidden');
    });
}

if (addColBtn) {
    addColBtn.addEventListener('click', () => {
        showPrompt('Añadir Nueva Columna', 'Nombre de la columna (ej: desarrollador, precio)', (colName) => {
            if (!colName) return;
            if (!isValidXmlName(colName)) {
                showToast('Nombre de columna no válido: usa letras, números, "_", "-" o "." (sin espacios) y que no empiece por número.', 'error');
                return;
            }
            if (RESERVED_COLUMNS.includes(colName.toLowerCase())) {
                showToast(`"${colName}" es un nombre reservado.`, 'error');
                return;
            }
            if (headers.includes(colName)) {
                showToast(`La columna "${colName}" ya existe.`, 'error');
                return;
            }
            headers.push(colName);
            data.forEach(row => row[colName] = '');
            saveColumnOrderLocally();
            renderView();
            saveBtn.classList.remove('hidden');
            showToast(`Columna "${colName}" añadida correctamente.`, 'success');
        });
    });
}

// Error Rendering
function renderError(message) {
    const wrapper = document.querySelector('.table-wrapper');
    wrapper.innerHTML = `
        <div style="text-align: center; padding: 3rem; color: var(--red-500); background: var(--white); border-radius: 16px;">
            <i class="fas fa-exclamation-circle" style="font-size: 2.5rem; margin-bottom: 1rem;"></i>
            <h3 style="color: var(--black); margin-bottom: 0.5rem;">Aviso</h3>
            <p style="color: var(--neutral-600); max-width: 500px; margin: 0 auto;">${escapeHtml(message)}</p>
            <a href="index.html" class="btn-primary" style="display: inline-block; margin-top: 1.5rem; text-decoration: none; background: var(--purple-600);">
                <i class="fas fa-arrow-left"></i> Volver al Panel
            </a>
        </div>
    `;
}

function renderRestoreAccess(folderName) {
    const wrapper = document.querySelector('.table-wrapper');
    wrapper.innerHTML = `
        <div style="text-align: center; padding: 3rem; background: var(--white); border-radius: 16px;">
            <div style="background: var(--white); border-radius: 16px; padding: 2rem; border: 1px solid var(--neutral-200); display: inline-block; max-width: 440px;">
                <i class="fas fa-lock" style="font-size: 2.5rem; color: var(--purple-600); margin-bottom: 1rem;"></i>
                <h3 style="margin-bottom: 0.5rem;">Acceso Requerido</h3>
                <p style="color: var(--neutral-500); margin-bottom: 1.5rem; font-size: 0.875rem;">
                    Se requiere permiso del navegador para acceder a la carpeta "${escapeHtml(folderName)}" y abrir "${escapeHtml(filename)}".
                </p>
                <button id="restoreBtn" class="btn-primary" style="width: 100%; background: var(--purple-600);">
                    <i class="fas fa-key"></i> Confirmar Acceso
                </button>
            </div>
        </div>
    `;

    document.getElementById('restoreBtn').addEventListener('click', async () => {
        try {
            const options = { mode: 'readwrite' };
            if (await directoryHandle.requestPermission(options) === 'granted') {
                await fetchXml();
            }
        } catch (err) {
            console.error('Error requesting permission:', err);
        }
    });
}

// Options Modal Listeners
if (optionsBtn) {
    optionsBtn.addEventListener('click', () => {
        defaultViewSelect.value = localStorage.getItem('minixml_defaultView') || 'table';
        defaultFitSelect.value = localStorage.getItem('minixml_defaultFit') || 'contain';
        defaultPosSelect.value = localStorage.getItem('minixml_defaultPos') || 'center';
        if (tableDensitySelect) {
            tableDensitySelect.value = localStorage.getItem('minixml_tableDensity') || 'normal';
        }
        if (showRowNumbersToggle) {
            showRowNumbersToggle.checked = localStorage.getItem('minixml_showRowNumbers') !== 'false';
        }

        titleKeySelect.innerHTML = '<option value="">Selecciona columna...</option>';
        headers.forEach(h => {
            const opt = document.createElement('option');
            opt.value = h;
            opt.textContent = h;
            titleKeySelect.appendChild(opt);
        });
        titleKeySelect.value = localStorage.getItem('minixml_titleKey') || (headers.includes('titulo') ? 'titulo' : '');

        loadRelations();
        renderRelationsListInOptions();
        optionsModal.classList.remove('hidden');
    });
}

if (closeOptionsModal) {
    closeOptionsModal.addEventListener('click', () => optionsModal.classList.add('hidden'));
}

if (closeInfoModal) {
    closeInfoModal.addEventListener('click', () => infoModal.classList.add('hidden'));
}

if (saveOptionsBtn) {
    saveOptionsBtn.addEventListener('click', () => {
        if (titleKeySelect.value) {
            localStorage.setItem('minixml_titleKey', titleKeySelect.value);
        }
        localStorage.setItem('minixml_defaultView', defaultViewSelect.value);
        localStorage.setItem('minixml_defaultFit', defaultFitSelect.value);
        localStorage.setItem('minixml_defaultPos', defaultPosSelect.value);
        if (tableDensitySelect) {
            localStorage.setItem('minixml_tableDensity', tableDensitySelect.value);
        }
        if (showRowNumbersToggle) {
            localStorage.setItem('minixml_showRowNumbers', showRowNumbersToggle.checked ? 'true' : 'false');
        }

        viewMode = pick(defaultViewSelect.value, ALLOWED_VIEWS, 'table');
        const tvBtn = document.getElementById('tableViewBtn');
        const cvBtn = document.getElementById('cardViewBtn');
        if (tvBtn && cvBtn) {
            tvBtn.classList.toggle('active', viewMode === 'table');
            cvBtn.classList.toggle('active', viewMode === 'cards');
        }

        renderView();
        optionsModal.classList.add('hidden');
        showToast('Preferencias de visualización actualizadas.', 'success');
    });
}

// Initial Setup
async function init() {
    renderUserAvatar();

    const urlParams = new URLSearchParams(window.location.search);
    // URLSearchParams ya decodifica el valor: decodificarlo otra vez rompía nombres con '%'
    filename = urlParams.get('file') || 'Videojuegos.xml';

    const defaultAdminSetting = localStorage.getItem('minixml_defaultAdmin') === 'true';
    isAdmin = urlParams.has('admin') ? urlParams.get('admin') === 'true' : defaultAdminSetting;
    updateAdminToggleUI();

    if (adminToggle) {
        adminToggle.addEventListener('click', () => {
            isAdmin = !isAdmin;
            updateAdminToggleUI();
            const currentUrl = new URL(window.location.href);
            currentUrl.searchParams.set('admin', isAdmin);
            window.history.replaceState({}, '', currentUrl.toString());
            renderView();
        });
    }

    // View Toggles
    const tvBtn = document.getElementById('tableViewBtn');
    const cvBtn = document.getElementById('cardViewBtn');
    if (tvBtn && cvBtn) {
        tvBtn.addEventListener('click', () => {
            viewMode = 'table';
            tvBtn.classList.add('active');
            cvBtn.classList.remove('active');
            renderView();
        });
        cvBtn.addEventListener('click', () => {
            viewMode = 'cards';
            cvBtn.classList.add('active');
            tvBtn.classList.remove('active');
            renderView();
        });
    }

    const savedView = localStorage.getItem('minixml_defaultView');
    if (savedView) {
        viewMode = pick(savedView, ALLOWED_VIEWS, 'table');
        if (tvBtn && cvBtn) {
            tvBtn.classList.toggle('active', viewMode === 'table');
            cvBtn.classList.toggle('active', viewMode === 'cards');
        }
    }

    // Filter input
    if (filterInput) {
        filterInput.addEventListener('input', renderView);
    }

    // Download XML button (Requirement 2)
    if (downloadBtn) {
        downloadBtn.addEventListener('click', downloadXmlFile);
    }

    // Save changes button
    if (saveBtn) {
        saveBtn.addEventListener('click', saveChanges);
    }

    // Initialize Independent Filters (Requirement 6)
    initAdvFilters();

    // Load relations
    loadRelations();

    // Fetch and render the XML document
    await fetchXml();
}

init();
