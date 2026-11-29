// Configuration Page Logic - MiniXMLVisor

// Utilidades de seguridad
function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function isSafeFilename(name) {
    return typeof name === 'string' && name.length > 0 && name.length <= 200 &&
        /\.xml$/i.test(name) && !/[\\/\u0000-\u001F]/.test(name) && name !== '.xml';
}

function isSafeAvatarUrl(url) {
    return typeof url === 'string' && /^(data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+|https?:\/\/[^\s"'<>]+)$/i.test(url);
}

function isSafeIconClass(icon) {
    return typeof icon === 'string' && /^fa-[a-z0-9-]{1,40}$/.test(icon);
}

// Directorio de imágenes: ruta relativa simple (sin '..', sin URLs externas ni rutas absolutas)
function sanitizeImagesDir(dir) {
    const clean = String(dir || '').trim();
    return /^[\w\-. ]+(\/[\w\-. ]+)*$/.test(clean) && !clean.includes('..') ? clean : 'imagenes';
}

function pick(value, allowed, fallback) {
    return allowed.includes(value) ? value : fallback;
}

// IndexedDB for Storing Uploaded Images
const IMG_DB_NAME = 'XMLManagerImagesDB';
const IMG_STORE = 'images';

function getImagesDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(IMG_DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(IMG_STORE, { keyPath: 'name' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function saveImage(name, blob) {
    const db = await getImagesDB();
    const tx = db.transaction(IMG_STORE, 'readwrite');
    tx.objectStore(IMG_STORE).put({ name, blob, nameLower: name.toLowerCase(), date: Date.now() });
    return new Promise((res, rej) => {
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error);
    });
}

async function getAllImages() {
    try {
        const db = await getImagesDB();
        const tx = db.transaction(IMG_STORE, 'readonly');
        return new Promise((res) => {
            const req = tx.objectStore(IMG_STORE).getAll();
            req.onsuccess = () => res(req.result || []);
            req.onerror = () => res([]);
        });
    } catch(e) {
        return [];
    }
}

async function deleteImage(name) {
    const db = await getImagesDB();
    const tx = db.transaction(IMG_STORE, 'readwrite');
    tx.objectStore(IMG_STORE).delete(name);
    return new Promise((res, rej) => {
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
    });
}

// State
let relations = [];
let userSettings = {
    userName: localStorage.getItem('minixml_userName') || 'Usuario',
    avatarUrl: localStorage.getItem('minixml_avatarUrl') || '',
    avatarIcon: localStorage.getItem('minixml_avatarIcon') || 'fa-user',
    defaultView: localStorage.getItem('minixml_defaultView') || 'table',
    titleKey: localStorage.getItem('minixml_titleKey') || 'titulo',
    defaultFit: localStorage.getItem('minixml_defaultFit') || 'contain',
    defaultPos: localStorage.getItem('minixml_defaultPos') || 'center',
    tableDensity: localStorage.getItem('minixml_tableDensity') || 'normal',
    showRowNumbers: localStorage.getItem('minixml_showRowNumbers') !== 'false',
    imagesDir: localStorage.getItem('minixml_imagesDir') || 'imagenes',
    defaultAdmin: localStorage.getItem('minixml_defaultAdmin') === 'true',
    confirmDelete: localStorage.getItem('minixml_confirmDelete') !== 'false'
};

// Elements
const tabBtns = document.querySelectorAll('.tab-btn');
const tabPanes = document.querySelectorAll('.tab-pane');
const relationsContainer = document.getElementById('relationsContainer');
const showAddRelationBtn = document.getElementById('showAddRelationBtn');
const addRelationBox = document.getElementById('addRelationBox');
const cancelAddRelationBtn = document.getElementById('cancelAddRelationBtn');
const confirmAddRelationBtn = document.getElementById('confirmAddRelationBtn');

const targetXmlInput = document.getElementById('targetXmlInput');
const localKeyInput = document.getElementById('localKeyInput');
const remoteKeyInput = document.getElementById('remoteKeyInput');
const descRelInput = document.getElementById('descRelInput');

const configDefaultView = document.getElementById('configDefaultView');
const configTitleKey = document.getElementById('configTitleKey');
const configDefaultFit = document.getElementById('configDefaultFit');
const configDefaultPos = document.getElementById('configDefaultPos');
const configTableDensity = document.getElementById('configTableDensity');
const configShowRowNumbers = document.getElementById('configShowRowNumbers');
const configImagesDir = document.getElementById('configImagesDir');

const configUserName = document.getElementById('configUserName');
const avatarFileInput = document.getElementById('avatarFileInput');
const removeAvatarPhotoBtn = document.getElementById('removeAvatarPhotoBtn');
const avatarChoices = document.querySelectorAll('.avatar-icon-choice');
const profileAvatarBig = document.getElementById('profileAvatarBig');
const profileBigIcon = document.getElementById('profileBigIcon');
const navAvatarContainer = document.getElementById('navAvatarContainer');
const navAvatarIcon = document.getElementById('navAvatarIcon');

const saveAllConfigBtn = document.getElementById('saveAllConfigBtn');
const imageDropZone = document.getElementById('imageDropZone');
const imageFileInput = document.getElementById('imageFileInput');
const storedImagesGrid = document.getElementById('storedImagesGrid');

const exportConfigBtn = document.getElementById('exportConfigBtn');
const importConfigFile = document.getElementById('importConfigFile');
const resetFactoryBtn = document.getElementById('resetFactoryBtn');

// Initialize
function init() {
    loadRelations();
    renderRelations();
    populateFormValues();
    updateAvatarPreviews();
    loadCatalogImages();
    setupEventListeners();
}

// Tabs
function setupEventListeners() {
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const tabId = btn.dataset.tab;
            tabBtns.forEach(b => b.classList.remove('active'));
            tabPanes.forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(tabId).classList.add('active');
        });
    });

    // Relations
    showAddRelationBtn.addEventListener('click', () => addRelationBox.classList.remove('hidden'));
    cancelAddRelationBtn.addEventListener('click', () => addRelationBox.classList.add('hidden'));

    confirmAddRelationBtn.addEventListener('click', () => {
        const target = targetXmlInput.value.trim();
        const local = localKeyInput.value.trim();
        const remote = remoteKeyInput.value.trim();
        const desc = descRelInput.value.trim();

        if (!target || !local || !remote) {
            showToast('Por favor, completa el archivo objetivo, columna local y remota.', 'error');
            return;
        }

        if (!isSafeFilename(target)) {
            showToast('El archivo objetivo debe ser un nombre de archivo .xml (sin rutas).', 'error');
            return;
        }

        relations.push({
            id: Date.now(),
            targetFile: target,
            localKey: local,
            remoteKey: remote,
            description: desc
        });

        saveRelations();
        renderRelations();

        targetXmlInput.value = '';
        localKeyInput.value = '';
        remoteKeyInput.value = '';
        descRelInput.value = '';
        addRelationBox.classList.add('hidden');
    });

    // Avatar Photo Upload
    avatarFileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) {
            showToast('El avatar debe ser una imagen PNG, JPG, GIF o WebP.', 'error');
            e.target.value = '';
            return;
        }
        if (file.size > 1024 * 1024) {
            showToast('La imagen del avatar no puede superar 1 MB.', 'error');
            e.target.value = '';
            return;
        }

        const reader = new FileReader();
        reader.onload = (event) => {
            userSettings.avatarUrl = event.target.result;
            updateAvatarPreviews();
        };
        reader.readAsDataURL(file);
    });

    removeAvatarPhotoBtn.addEventListener('click', () => {
        userSettings.avatarUrl = '';
        updateAvatarPreviews();
    });

    // Avatar Icon Choice
    avatarChoices.forEach(btn => {
        btn.addEventListener('click', () => {
            userSettings.avatarIcon = isSafeIconClass(btn.dataset.icon) ? btn.dataset.icon : 'fa-user';
            userSettings.avatarUrl = ''; // Switch back to icon
            avatarChoices.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            updateAvatarPreviews();
        });
    });

    // Image Upload Dropzone
    imageDropZone.addEventListener('click', () => imageFileInput.click());
    imageFileInput.addEventListener('change', async (e) => {
        if (!e.target.files.length) return;
        await storeImageFiles(e.target.files);
        e.target.value = '';
    });

    // Drag and drop for images
    imageDropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        imageDropZone.style.borderColor = 'var(--purple-600)';
    });
    imageDropZone.addEventListener('dragleave', () => {
        imageDropZone.style.borderColor = 'var(--purple-200)';
    });
    imageDropZone.addEventListener('drop', async (e) => {
        e.preventDefault();
        imageDropZone.style.borderColor = 'var(--purple-200)';
        if (!e.dataTransfer.files.length) return;
        await storeImageFiles(e.dataTransfer.files);
    });

    // Save All Button
    saveAllConfigBtn.addEventListener('click', saveAll);

    // Backup & Restore
    exportConfigBtn.addEventListener('click', exportConfig);
    importConfigFile.addEventListener('change', importConfig);
    resetFactoryBtn.addEventListener('click', resetDefaults);
}

// Guarda en el catálogo solo archivos de imagen y avisa de los rechazados o fallidos
async function storeImageFiles(files) {
    let saved = 0;
    const rejected = [];
    for (const file of files) {
        if (!file.type.startsWith('image/')) {
            rejected.push(file.name);
            continue;
        }
        try {
            await saveImage(file.name, file);
            saved++;
        } catch (err) {
            console.error('Error saving image:', err);
            rejected.push(file.name);
        }
    }
    await loadCatalogImages();
    if (saved > 0) showToast(`${saved} imagen(es) añadida(s) al catálogo.`, 'success');
    if (rejected.length > 0) showToast(`No se pudieron guardar: ${rejected.join(', ')}`, 'error');
}

function loadRelations() {
    const raw = localStorage.getItem('minixml_relations');
    if (raw) {
        try { relations = JSON.parse(raw); } catch(e) { relations = []; }
        relations = sanitizeRelations(relations);
    } else {
        relations = [
            {
                targetFile: 'DetallesJuegos.xml',
                localKey: 'titulo',
                remoteKey: 'titulo',
                description: 'Enlaces oficiales, wikis, guías y tiendas de cada juego'
            }
        ];
        saveRelations();
    }
}

function sanitizeRelations(list) {
    if (!Array.isArray(list)) return [];
    return list
        .filter(r => r && typeof r.targetFile === 'string' && typeof r.localKey === 'string' && typeof r.remoteKey === 'string' && isSafeFilename(r.targetFile))
        .map(r => ({
            id: r.id,
            targetFile: r.targetFile,
            localKey: r.localKey.slice(0, 100),
            remoteKey: r.remoteKey.slice(0, 100),
            description: typeof r.description === 'string' ? r.description.slice(0, 300) : ''
        }));
}

function saveRelations() {
    localStorage.setItem('minixml_relations', JSON.stringify(relations));
}

function renderRelations() {
    relationsContainer.innerHTML = '';
    if (relations.length === 0) {
        relationsContainer.innerHTML = '<p style="font-size: 0.8rem; color: var(--neutral-400); text-align: center; padding: 1.5rem; background: var(--neutral-50); border-radius: 10px;">No hay uniones configuradas actualmente.</p>';
        return;
    }

    relations.forEach((rel, index) => {
        const item = document.createElement('div');
        item.style.background = 'var(--neutral-50)';
        item.style.padding = '0.75rem 1rem';
        item.style.borderRadius = '12px';
        item.style.border = '1px solid var(--neutral-200)';
        item.style.display = 'flex';
        item.style.justifyContent = 'space-between';
        item.style.alignItems = 'center';
        item.style.gap = '0.75rem';

        item.innerHTML = `
            <div>
                <div style="font-size: 0.85rem; font-weight: 700; color: var(--black); display: flex; align-items: center; gap: 0.4rem;">
                    <i class="fas fa-file-code" style="color: var(--purple-600);"></i>
                    <span>${escapeHtml(rel.targetFile)}</span>
                </div>
                <div style="font-size: 0.75rem; color: var(--neutral-600); margin-top: 0.15rem;">
                    Columna local: <b>${escapeHtml(rel.localKey)}</b> &rarr; Columna remota: <b>${escapeHtml(rel.remoteKey)}</b>
                </div>
                ${rel.description ? `<div style="font-size: 0.7rem; color: var(--neutral-400); margin-top: 0.1rem;">${escapeHtml(rel.description)}</div>` : ''}
            </div>
            <div style="display: flex; align-items: center; gap: 0.4rem;">
                <a href="view.html?file=${encodeURIComponent(rel.targetFile)}" target="_blank" class="btn-secondary" style="font-size: 0.72rem; padding: 4px 8px; text-decoration: none; display: inline-flex; align-items: center; gap: 4px; border-radius: 6px; background: white; border: 1px solid var(--purple-200); color: var(--purple-700);" title="Abrir ${escapeHtml(rel.targetFile)} en visor">
                    <i class="fas fa-external-link-alt" style="font-size: 0.65rem;"></i> Abrir
                </a>
                <button class="btn-icon" onclick="deleteRelationByIndex(${index})" style="color: var(--red-500); background: transparent;" title="Eliminar relación">
                    <i class="fas fa-trash"></i>
                </button>
            </div>
        `;
        relationsContainer.appendChild(item);
    });
}

window.deleteRelationByIndex = (idx) => {
    relations.splice(idx, 1);
    saveRelations();
    renderRelations();
};

function populateFormValues() {
    configDefaultView.value = userSettings.defaultView;
    configTitleKey.value = userSettings.titleKey;
    configDefaultFit.value = userSettings.defaultFit;
    configDefaultPos.value = userSettings.defaultPos;
    configTableDensity.value = userSettings.tableDensity;
    configShowRowNumbers.checked = userSettings.showRowNumbers;
    configImagesDir.value = userSettings.imagesDir;

    configUserName.value = userSettings.userName;
    document.getElementById('configDefaultAdmin').value = userSettings.defaultAdmin ? 'true' : 'false';
    document.getElementById('configConfirmDelete').checked = userSettings.confirmDelete;

    avatarChoices.forEach(b => {
        b.classList.toggle('active', b.dataset.icon === userSettings.avatarIcon && !userSettings.avatarUrl);
    });
}

function renderAvatarInto(container, className) {
    if (!container) return;
    container.innerHTML = '';
    if (userSettings.avatarUrl && isSafeAvatarUrl(userSettings.avatarUrl)) {
        const img = document.createElement('img');
        img.src = userSettings.avatarUrl;
        img.className = 'nav-avatar-img';
        img.alt = userSettings.userName || 'Usuario';
        container.appendChild(img);
    } else {
        const icon = document.createElement('i');
        icon.className = `fas ${isSafeIconClass(userSettings.avatarIcon) ? userSettings.avatarIcon : 'fa-user'}`;
        container.appendChild(icon);
    }
}

function updateAvatarPreviews() {
    // Big Preview in User Tab and Top Bar Avatar
    renderAvatarInto(profileAvatarBig);
    renderAvatarInto(navAvatarContainer);

    const navName = document.getElementById('navUserName');
    if (navName) {
        navName.textContent = userSettings.userName || 'Usuario';
    }
}

async function loadCatalogImages() {
    const images = await getAllImages();
    storedImagesGrid.innerHTML = '';

    if (images.length === 0) {
        storedImagesGrid.innerHTML = '<p style="grid-column: 1 / -1; font-size: 0.75rem; color: var(--neutral-400); text-align: center; padding: 1rem;">No hay fotos subidas en el catálogo web.</p>';
        return;
    }

    images.forEach(img => {
        const url = URL.createObjectURL(img.blob);
        const card = document.createElement('div');
        card.style.background = 'white';
        card.style.border = '1px solid var(--neutral-200)';
        card.style.borderRadius = '8px';
        card.style.overflow = 'hidden';
        card.style.display = 'flex';
        card.style.flexDirection = 'column';

        // El nombre del archivo es dato no confiable: se escapa y se pasa por listeners, no por onclick
        const safeName = escapeHtml(img.name);
        card.innerHTML = `
            <div style="height: 90px; background: #000; display: flex; align-items: center; justify-content: center; overflow: hidden;">
                <img style="width: 100%; height: 100%; object-fit: contain;" alt="${safeName}">
            </div>
            <div style="padding: 0.5rem; flex: 1; display: flex; flex-direction: column; justify-content: space-between;">
                <div style="font-size: 0.7rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${safeName}">
                    ${safeName}
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 0.4rem;">
                    <button class="btn-copy-name" data-action="copy" style="font-size: 0.65rem; background: none; border: none; color: var(--purple-600); font-weight: 700;">Copiar</button>
                    <button class="btn-del-img" data-action="delete" style="font-size: 0.65rem; background: none; border: none; color: var(--red-500);"><i class="fas fa-trash"></i></button>
                </div>
            </div>
        `;
        const preview = card.querySelector('img');
        preview.addEventListener('load', () => URL.revokeObjectURL(url));
        preview.src = url;
        card.querySelector('[data-action="copy"]').addEventListener('click', () => window.copyImgName(img.name));
        card.querySelector('[data-action="delete"]').addEventListener('click', () => window.removeCatalogImg(img.name));
        storedImagesGrid.appendChild(card);
    });
}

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

window.copyImgName = (name) => {
    navigator.clipboard.writeText(name)
        .then(() => showToast(`Nombre copiado: "${name}"`, 'info'))
        .catch(() => showToast('No se pudo copiar al portapapeles.', 'error'));
};

window.removeCatalogImg = async (name) => {
    showConfirm(`¿Deseas eliminar la imagen "${name}" del catálogo?`, async () => {
        try {
            await deleteImage(name);
            await loadCatalogImages();
            showToast(`Imagen "${name}" eliminada del catálogo.`, 'info');
        } catch (err) {
            showToast('No se pudo eliminar la imagen.', 'error');
        }
    });
};

// Escribe todos los ajustes en localStorage. Devuelve false si el navegador rechaza la escritura (cuota llena)
function persistSettings() {
    try {
        localStorage.setItem('minixml_userName', userSettings.userName);
        localStorage.setItem('minixml_avatarUrl', userSettings.avatarUrl || '');
        localStorage.setItem('minixml_avatarIcon', userSettings.avatarIcon || 'fa-user');
        localStorage.setItem('minixml_defaultView', userSettings.defaultView);
        localStorage.setItem('minixml_titleKey', userSettings.titleKey);
        localStorage.setItem('minixml_defaultFit', userSettings.defaultFit);
        localStorage.setItem('minixml_defaultPos', userSettings.defaultPos);
        localStorage.setItem('minixml_tableDensity', userSettings.tableDensity);
        localStorage.setItem('minixml_showRowNumbers', userSettings.showRowNumbers);
        localStorage.setItem('minixml_imagesDir', userSettings.imagesDir);
        localStorage.setItem('minixml_defaultAdmin', userSettings.defaultAdmin);
        localStorage.setItem('minixml_confirmDelete', userSettings.confirmDelete);
        return true;
    } catch (err) {
        console.error('Error saving settings:', err);
        return false;
    }
}

function saveAll() {
    userSettings.userName = configUserName.value.trim().slice(0, 60) || 'Usuario';
    userSettings.defaultView = pick(configDefaultView.value, ['table', 'cards'], 'table');
    userSettings.titleKey = configTitleKey.value.trim() || 'titulo';
    userSettings.defaultFit = pick(configDefaultFit.value, ['contain', 'cover'], 'contain');
    userSettings.defaultPos = pick(configDefaultPos.value, ['center', 'top', 'bottom', 'left', 'right'], 'center');
    userSettings.tableDensity = pick(configTableDensity.value, ['compact', 'normal', 'spacious'], 'normal');
    userSettings.showRowNumbers = configShowRowNumbers.checked;
    userSettings.imagesDir = sanitizeImagesDir(configImagesDir.value);
    configImagesDir.value = userSettings.imagesDir;
    userSettings.defaultAdmin = document.getElementById('configDefaultAdmin').value === 'true';
    userSettings.confirmDelete = document.getElementById('configConfirmDelete').checked;

    const ok = persistSettings();
    if (ok) {
        try { saveRelations(); } catch (err) { console.error(err); }
    }
    updateAvatarPreviews();

    if (ok) {
        showToast('¡Preferencias y configuración guardadas correctamente!', 'success');
    } else {
        showToast('No se pudo guardar: el almacenamiento del navegador está lleno (prueba con un avatar más pequeño).', 'error');
    }
}

function exportConfig() {
    const backup = {
        settings: userSettings,
        relations: relations,
        date: new Date().toISOString()
    };
    // Blob en lugar de data: URI (los data: URI grandes, con avatar, fallan en algunos navegadores)
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const dlAnchor = document.createElement('a');
    dlAnchor.href = url;
    dlAnchor.download = `minixmlvisor_config_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(dlAnchor);
    dlAnchor.click();
    document.body.removeChild(dlAnchor);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Archivo de configuración exportado.', 'success');
}

// Un JSON importado es un dato no confiable: se aceptan solo claves conocidas y valores válidos
function sanitizeImportedSettings(raw, current) {
    const r = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const str = (v, fb, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fb);
    const bool = (v, fb) => (typeof v === 'boolean' ? v : (v === 'true' ? true : (v === 'false' ? false : fb)));
    return {
        userName: str(r.userName, current.userName, 60),
        avatarUrl: isSafeAvatarUrl(r.avatarUrl) ? r.avatarUrl : '',
        avatarIcon: isSafeIconClass(r.avatarIcon) ? r.avatarIcon : 'fa-user',
        defaultView: pick(r.defaultView, ['table', 'cards'], current.defaultView),
        titleKey: str(r.titleKey, current.titleKey, 100),
        defaultFit: pick(r.defaultFit, ['contain', 'cover'], current.defaultFit),
        defaultPos: pick(r.defaultPos, ['center', 'top', 'bottom', 'left', 'right'], current.defaultPos),
        tableDensity: pick(r.tableDensity, ['compact', 'normal', 'spacious'], current.tableDensity),
        showRowNumbers: bool(r.showRowNumbers, current.showRowNumbers),
        imagesDir: sanitizeImagesDir(r.imagesDir || current.imagesDir),
        defaultAdmin: bool(r.defaultAdmin, current.defaultAdmin),
        confirmDelete: bool(r.confirmDelete, current.confirmDelete)
    };
}

function importConfig(e) {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
        showToast('El archivo de configuración es demasiado grande.', 'error');
        e.target.value = '';
        return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
        try {
            const parsed = JSON.parse(event.target.result);
            if (!parsed || typeof parsed !== 'object' || (!parsed.settings && !parsed.relations)) {
                throw new Error('Formato no reconocido');
            }
            if (parsed.settings) {
                userSettings = sanitizeImportedSettings(parsed.settings, userSettings);
                populateFormValues();
                updateAvatarPreviews();
                if (!persistSettings()) {
                    showToast('Configuración importada, pero no se pudo guardar (almacenamiento lleno).', 'error');
                    return;
                }
            }
            if (parsed.relations) {
                relations = sanitizeRelations(parsed.relations);
                saveRelations();
                renderRelations();
            }
            showToast('Configuración importada y aplicada exitosamente.', 'success');
        } catch(err) {
            showToast('Error al leer el archivo de configuración JSON.', 'error');
        }
    };
    reader.readAsText(file);
    e.target.value = '';
}

function resetDefaults() {
    showConfirm('¿Restablecer todos los ajustes y relaciones a valores de fábrica?', () => {
        localStorage.clear();
        showToast('Ajustes restablecidos. Recargando...', 'info');
        setTimeout(() => location.reload(), 600);
    });
}


// Start
init();
