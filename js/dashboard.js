// Dashboard Logic - MiniXMLVisor
let allFiles = [];
let directoryHandle = null;
let isAdmin = localStorage.getItem('minixml_defaultAdmin') === 'true';

const linkFolderBtn = document.getElementById('linkFolderBtn');
const newFileBtn = document.getElementById('newFileBtn');
const fileGrid = document.getElementById('fileGrid');
const emptyState = document.getElementById('emptyState');
const searchInput = document.getElementById('searchInput');
const adminToggle = document.getElementById('adminToggle');
const navAvatarContainer = document.getElementById('navAvatarContainer');

// Utilidades de seguridad
function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

// Nombre de elemento XML válido (sin espacios ni símbolos, no empieza por número)
function isValidXmlName(name) {
    return /^[A-Za-z_\u00C0-\uFFFF][\w.\-\u00B7\u00C0-\uFFFF]*$/.test(name) && !/^xml/i.test(name);
}

function isSafeFilename(name) {
    return typeof name === 'string' && name.length > 0 && name.length <= 200 &&
        /\.xml$/i.test(name) && !/[\\/\u0000-\u001F]/.test(name) && name !== '.xml';
}

function escapeXml(value) {
    return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[<>&"']/g, c => ({
        '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
    }[c]));
}

function isSafeAvatarUrl(url) {
    return typeof url === 'string' && /^(data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+|https?:\/\/[^\s"'<>]+)$/i.test(url);
}

function isSafeIconClass(icon) {
    return typeof icon === 'string' && /^fa-[a-z0-9-]{1,40}$/.test(icon);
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

// Modal Elements
const newFileModal = document.getElementById('newFileModal');
const closeModal = document.getElementById('closeModal');
const cancelBtn = document.getElementById('cancelBtn');
const newFileForm = document.getElementById('newFileForm');
const addColumnBtn = document.getElementById('addColumnBtn');
const columnsContainer = document.getElementById('columnsContainer');

// IndexedDB for Handle Persistence
const DB_NAME = 'XMLManagerDB';
const STORE_NAME = 'handles';

async function getDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function saveHandle(handle) {
    const db = await getDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, 'directory');
    return new Promise((resolve) => tx.oncomplete = resolve);
}

async function forgetHandle() {
    const db = await getDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete('directory');
    return new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

async function loadHandle() {
    try {
        const db = await getDB();
        const tx = db.transaction(STORE_NAME, 'readonly');
        const handle = await new Promise((resolve) => {
            const req = tx.objectStore(STORE_NAME).get('directory');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        });
        return handle;
    } catch (e) {
        return null;
    }
}

// Render User Avatar in Navbar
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

// Initialize
async function init() {
    renderUserAvatar();

    directoryHandle = await loadHandle();
    if (directoryHandle) {
        const options = { mode: 'readwrite' };
        try {
            const permission = await directoryHandle.queryPermission(options);
            if (permission === 'granted') {
                await scanFiles();
                renderFiles();
            } else {
                renderRestoreAccess(directoryHandle.name);
            }
        } catch (e) {
            console.error('Error checking handle permission:', e);
            directoryHandle = null;
            await loadSampleFiles();
            renderFiles();
        }
    } else {
        await loadSampleFiles();
        renderFiles();
    }
    
    // Admin Toggle
    if (adminToggle) {
        adminToggle.textContent = isAdmin ? 'Modo Administrador' : 'Modo Visualización';
        adminToggle.classList.toggle('admin-active', isAdmin);
        adminToggle.addEventListener('click', () => {
            isAdmin = !isAdmin;
            adminToggle.textContent = isAdmin ? 'Modo Administrador' : 'Modo Visualización';
            adminToggle.classList.toggle('admin-active', isAdmin);
            renderFiles();
        });
    }

}


// Fallback to load XMLs included in project
async function loadSampleFiles() {
    const defaultList = ['Videojuegos.xml', 'DetallesJuegos.xml'];
    allFiles = [];
    for (const name of defaultList) {
        try {
            const res = await fetch(`XMLs/${encodeURIComponent(name)}`, { method: 'HEAD' });
            if (res.ok) {
                allFiles.push({ name, isSample: true });
            }
        } catch(e) {}
    }
}

// Render Restore Access
function renderRestoreAccess(folderName) {
    updateLinkButton();
    if (emptyState) emptyState.classList.add('hidden');
    fileGrid.innerHTML = `
        <div class="restore-access-card" style="grid-column: 1 / -1; text-align: center; padding: 3rem; background: var(--white); border-radius: 24px; border: 2px dashed var(--neutral-200);">
            <i class="fas fa-lock" style="font-size: 3rem; color: var(--neutral-400); margin-bottom: 1rem;"></i>
            <h3>Acceso a "${escapeHtml(folderName)}" bloqueado</h3>
            <p style="color: var(--neutral-500); margin-bottom: 1.5rem;">El navegador requiere que confirmes el acceso a la carpeta local cada vez que abres la página.</p>
            <button id="restoreBtn" class="btn-primary" style="background: var(--purple-600);">
                <i class="fas fa-key"></i> Restaurar Acceso
            </button>
            <button id="forgetBtn" class="btn-secondary" style="margin-left: 0.5rem;">
                <i class="fas fa-trash"></i> Olvidar Carpeta
            </button>
        </div>
    `;

    document.getElementById('restoreBtn').addEventListener('click', async () => {
        try {
            const options = { mode: 'readwrite' };
            if (await directoryHandle.requestPermission(options) === 'granted') {
                await scanFiles();
                renderFiles();
            }
        } catch (err) {
            console.error('Error requesting permission:', err);
        }
    });

    document.getElementById('forgetBtn').addEventListener('click', async () => {
        await forgetHandle();
        directoryHandle = null;
        await loadSampleFiles();
        renderFiles();
    });
}

// Link Folder
linkFolderBtn.addEventListener('click', async () => {
    if (!window.showDirectoryPicker) {
        alert('Tu navegador no soporta la API de selección de carpetas locales o está restringido en iFrame. Puedes usar los documentos de muestra de la carpeta XMLs/.');
        return;
    }
    
    if (directoryHandle) {
        if (!confirm('¿Desvincular carpeta actual?')) return;
        await forgetHandle();
        directoryHandle = null;
        await loadSampleFiles();
        renderFiles();
    } else {
        try {
            directoryHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
            await saveHandle(directoryHandle);
            await scanFiles();
            renderFiles();
        } catch (err) {
            if (err.name !== 'AbortError') console.error('Error selecting folder:', err);
        }
    }
});

// New File Modal Logic
function openModal() {
    newFileModal.classList.remove('hidden');
    newFileForm.reset();
    columnsContainer.innerHTML = `
        <div class="column-input-row">
            <input type="text" class="column-name" placeholder="Nombre de la columna" required>
            <button type="button" class="btn-icon remove-col" disabled><i class="fas fa-minus"></i></button>
        </div>
    `;
}

function hideModal() {
    newFileModal.classList.add('hidden');
}

newFileBtn.addEventListener('click', openModal);
closeModal.addEventListener('click', hideModal);
cancelBtn.addEventListener('click', hideModal);

addColumnBtn.addEventListener('click', () => {
    const row = document.createElement('div');
    row.className = 'column-input-row';
    row.innerHTML = `
        <input type="text" class="column-name" placeholder="Nombre de la columna" required>
        <button type="button" class="btn-icon remove-col"><i class="fas fa-minus"></i></button>
    `;
    columnsContainer.appendChild(row);
    updateRemoveButtons();
});

columnsContainer.addEventListener('click', (e) => {
    if (e.target.closest('.remove-col')) {
        e.target.closest('.column-input-row').remove();
        updateRemoveButtons();
    }
});

function updateRemoveButtons() {
    const rows = columnsContainer.querySelectorAll('.column-input-row');
    rows.forEach(row => {
        const btn = row.querySelector('.remove-col');
        btn.disabled = rows.length === 1;
    });
}

newFileForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const filename = document.getElementById('fileName').value.trim();
    const rootName = document.getElementById('rootName').value.trim();
    const itemName = document.getElementById('itemName').value.trim();
    const columnNames = Array.from(document.querySelectorAll('.column-name')).map(input => input.value.trim());

    const safeName = /\.xml$/i.test(filename) ? filename : `${filename}.xml`;

    // Validaciones: el nombre acaba en una ruta de archivo y el resto en etiquetas XML
    if (!isSafeFilename(safeName)) {
        showToast('Nombre de archivo no válido: no puede contener "/" ni "\\".', 'error');
        return;
    }
    const invalidNames = [rootName, itemName, ...columnNames].filter(n => !isValidXmlName(n));
    if (invalidNames.length > 0) {
        showToast(`Nombre(s) no válido(s) para XML: ${invalidNames.join(', ')}. Usa letras, números, "_", "-" o "." sin espacios, sin empezar por número.`, 'error');
        return;
    }
    if (columnNames.some(n => ['id', 'config'].includes(n.toLowerCase()))) {
        showToast('Los nombres de columna "id" y "config" están reservados.', 'error');
        return;
    }
    if (new Set(columnNames).size !== columnNames.length) {
        showToast('Hay nombres de columna repetidos.', 'error');
        return;
    }

    // Build initial XML content
    let columnsXml = '';
    columnNames.forEach(col => {
        columnsXml += `    <${col}>Dato ejemplo</${col}>\n`;
    });

    const initialContent = `<?xml version="1.0" encoding="UTF-8"?>
<${rootName}>
  <${itemName} id="row_1">
${columnsXml}  </${itemName}>
</${rootName}>`;

    if (directoryHandle) {
        try {
            // No sobrescribir un archivo existente: perdería todos sus datos
            let exists = true;
            try {
                await directoryHandle.getFileHandle(safeName);
            } catch (err) {
                if (err.name === 'NotFoundError') exists = false; else throw err;
            }
            if (exists) {
                showToast(`Ya existe "${safeName}" en la carpeta. Elige otro nombre.`, 'error');
                return;
            }

            const fileHandle = await directoryHandle.getFileHandle(safeName, { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(initialContent);
            await writable.close();
            hideModal();
            await scanFiles();
            renderFiles();
        } catch (err) {
            console.error('Error creating file:', err);
            showToast(`Error al crear el archivo: ${err.message}`, 'error');
        }
    } else {
        // Offer download of newly created XML
        hideModal();
        const blob = new Blob([initialContent], { type: 'application/xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        allFiles.push({ name: safeName, isCustom: true, content: initialContent });
        renderFiles();
    }
});

// Scan Files
async function scanFiles() {
    allFiles = [];
    if (directoryHandle) {
        try {
            const options = { mode: 'readwrite' };
            if (await directoryHandle.queryPermission(options) === 'granted' || await directoryHandle.requestPermission(options) === 'granted') {
                for await (const entry of directoryHandle.values()) {
                    if (entry.kind === 'file' && /\.xml$/i.test(entry.name)) {
                        allFiles.push({ name: entry.name });
                    }
                }
            }
        } catch (err) {
            console.error('Error scanning local files:', err);
        }
    }
}

// Estado del botón de vincular/desvincular carpeta
function updateLinkButton() {
    if (directoryHandle) {
        linkFolderBtn.innerHTML = '<i class="fas fa-unlink"></i> Desvincular Carpeta';
        linkFolderBtn.className = 'btn-secondary';
        linkFolderBtn.style.background = '';
    } else {
        linkFolderBtn.innerHTML = '<i class="fas fa-folder-open"></i> Vincular Carpeta Local';
        linkFolderBtn.className = 'btn-primary';
        linkFolderBtn.style.background = 'var(--purple-600)';
    }
}

// Render Files
function renderFiles() {
    const search = searchInput.value.toLowerCase();
    const filtered = allFiles.filter(f => f.name.toLowerCase().includes(search));

    fileGrid.innerHTML = '';
    updateLinkButton();

    if (emptyState) emptyState.classList.toggle('hidden', filtered.length > 0);

    filtered.forEach(file => {
        const card = document.createElement('div');
        card.className = 'card';
        card.style.height = 'auto';
        card.style.position = 'relative';

        // El nombre de archivo es dato no confiable: se escapa y nunca se inserta en atributos on*
        const safeName = escapeHtml(file.name);
        card.innerHTML = `
            <div class="card-icon" style="background: var(--purple-50); color: var(--purple-600);"><i class="fas fa-file-code"></i></div>
            <button class="card-delete" data-action="delete" style="${isAdmin ? '' : 'display: none;'}"><i class="fas fa-trash"></i></button>
            <h3 class="card-title" title="${safeName}">${safeName}</h3>
            <div class="card-footer" style="display: flex; flex-direction: column; gap: 0.5rem; margin-top: 1rem;">
                <div style="display: flex; gap: 0.5rem;">
                    <a href="view.html?file=${encodeURIComponent(file.name)}&admin=${isAdmin}" class="btn-primary" style="flex: 1; justify-content: center; text-decoration: none; background: var(--purple-600);">
                        <i class="fas ${isAdmin ? 'fa-edit' : 'fa-eye'}"></i> ${isAdmin ? 'Editar Tabla' : 'Ver Tabla'}
                    </a>
                </div>
                <button class="btn-toggle" data-action="download" style="width: 100%; justify-content: center; display: flex; align-items: center; gap: 0.5rem;">
                    <i class="fas fa-download" style="color: var(--purple-600);"></i> Descargar XML
                </button>
            </div>
        `;
        card.querySelector('[data-action="delete"]').addEventListener('click', () => window.deleteFile(file.name));
        card.querySelector('[data-action="download"]').addEventListener('click', () => window.downloadFile(file.name));
        fileGrid.appendChild(card);
    });
}

// Delete File
window.deleteFile = async (filename) => {
    const confirmDel = localStorage.getItem('minixml_confirmDelete') !== 'false';
    const executeDelete = async () => {
        try {
            if (directoryHandle) {
                await directoryHandle.removeEntry(filename);
                await scanFiles();
            } else {
                allFiles = allFiles.filter(f => f.name !== filename);
            }
            renderFiles();
            showToast(`Archivo "${filename}" eliminado.`, 'info');
        } catch (err) {
            console.error('Error deleting file:', err);
            showToast('Error al eliminar el archivo.', 'error');
        }
    };

    if (confirmDel) {
        showConfirm(`¿Estás seguro de que quieres eliminar "${filename}"?`, executeDelete);
    } else {
        await executeDelete();
    }
};

// Requirement 2: Functional XML Download
window.downloadFile = async (filename) => {
    try {
        let content = '';
        if (directoryHandle) {
            const fileHandle = await directoryHandle.getFileHandle(filename);
            const file = await fileHandle.getFile();
            content = await file.text();
        } else {
            const foundCustom = allFiles.find(f => f.name === filename && f.content);
            if (foundCustom) {
                content = foundCustom.content;
            } else {
                const res = await fetch(`XMLs/${encodeURIComponent(filename)}`);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                content = await res.text();
            }
        }
        
        const blob = new Blob([content], { type: 'application/xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
        console.error('Error downloading file:', err);
        showToast('Error al descargar el archivo.', 'error');
    }
};

// Search
searchInput.addEventListener('input', renderFiles);

// Initial Load
init();
