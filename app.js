/* ==========================================================================
   CONFIGURACIÓN Y VARIABLES GLOBALES
   ========================================================================== */
const MODO_RESTRINGIDO = false;

const CONFIG_IMPRESORAS = {
    "10.54.204.171": { nombre: "CONSERVAS", clave: "con2026" },
    "10.54.204.152": { nombre: "PASTA", clave: "pas2026" },
    "10.54.204.151": { nombre: "ETIQUETADO", clave: "eti2026" },
    "10.54.204.153": { nombre: "G8", clave: "" },
    "10.54.204.150": { nombre: "FEM", clave: "" }
};

let baseDeProductos = {};
let ultimaImpresora = "";
let historial = JSON.parse(localStorage.getItem('historial')) || [];
let modoActual = 'tabEtiquetaLibre';
let imagenActual = null;

// Fuentes disponibles para el editor de la etiqueta
const FUENTES_ETIQUETA = {
    sans:  'Arial, Helvetica, sans-serif',
    serif: 'Georgia, "Times New Roman", serif'
};
let seleccionEditorGuardada = null;

// Estado de control de impresora
let printerState = {
    isPaused: false,
    cancelPressTimeout: null
};

// Debounce para regenerar GFA escalado solo al soltar el slider
let _debounceGFA = null;
function debounceGFA(fn, ms = 400) {
    clearTimeout(_debounceGFA);
    _debounceGFA = setTimeout(fn, ms);
}

// Debounce para preview inline
let _debouncePreview = null;
function debouncePreview(fn, ms = 400) {
    clearTimeout(_debouncePreview);
    _debouncePreview = setTimeout(fn, ms);
}

/* ==========================================================================
   SISTEMA DE NAVEGACIÓN (TABS)
   ========================================================================== */
function cambiarTab(evt, nombreTab) {
    modoActual = nombreTab;

    const tabContents = document.getElementsByClassName("tab-content");
    for (let i = 0; i < tabContents.length; i++) {
        tabContents[i].classList.remove("active");
    }

    const tabBtns = document.getElementsByClassName("tab-btn");
    for (let i = 0; i < tabBtns.length; i++) {
        tabBtns[i].classList.remove("active");
    }

    document.getElementById(nombreTab).classList.add("active");
    if (evt) evt.currentTarget.classList.add("active");

    const controlesExtra = document.getElementById('controles-extra');
    if (controlesExtra) {
        controlesExtra.style.display = (nombreTab === 'tabModoIC' || nombreTab === 'tabModoImagen' || nombreTab === 'tabModoG8') ? 'none' : 'flex';
    }

    // Ocultar vista previa inline cuando se cambia de tab
    if (nombreTab !== 'tabEtiquetaLibre') {
        ocultarPreviewInline();
    }

    validar();
}

const URL_NUEVA_VERSION = "https://zebra-v7.vercel.app/";
let contadorRedireccionVersion = null;

function irANuevaVersion() {
    if (contadorRedireccionVersion !== null) {
        clearInterval(contadorRedireccionVersion);
        contadorRedireccionVersion = null;
    }
    window.location.replace(URL_NUEVA_VERSION);
}

function iniciarContadorVersion(segundos = 5) {
    const contador = document.getElementById('contadorVersion');
    if (!contador) return;

    let restante = segundos;
    contador.textContent = restante;

    if (contadorRedireccionVersion !== null) {
        clearInterval(contadorRedireccionVersion);
    }

    contadorRedireccionVersion = setInterval(() => {
        restante -= 1;
        contador.textContent = restante;

        if (restante <= 0) {
            clearInterval(contadorRedireccionVersion);
            contadorRedireccionVersion = null;
            irANuevaVersion();
        }
    }, 1000);
}

/* ==========================================================================
   INICIALIZACIÓN Y CARGA DE DATOS
   ========================================================================== */
window.onload = async () => {
    iniciarContadorVersion();
    const fechaInput = document.getElementById('fechaEtiqueta');
    if (fechaInput) fechaInput.value = new Date().toISOString().split('T')[0];

    const savedTheme = localStorage.getItem('theme');
    if (savedTheme) {
        document.documentElement.setAttribute('data-theme', savedTheme);
        const icon = document.getElementById('theme-icon');
        if (icon) icon.innerText = savedTheme === 'dark' ? '☀️' : '🌙';
    }

    try {
        const response = await fetch('productos.json');
        if (!response.ok) throw new Error("Error carga JSON");
        baseDeProductos = await response.json();
        popularDatalistIC();
    } catch (error) {
        console.error("Error:", error);
    }

    document.getElementById('copias').addEventListener('input', validarSeguridad);
    
    // Agregar listeners para actualizar preview cuando cambien tamaño u orientación
    document.getElementById('tamano').addEventListener('change', () => {
        if (modoActual === 'tabEtiquetaLibre') {
            debouncePreview(() => {
                const zpl = generarZPL();
                mostrarPreviewInline(zpl);
            });
        }
    });
    
    document.getElementById('orientacion').addEventListener('change', () => {
        if (modoActual === 'tabEtiquetaLibre') {
            debouncePreview(() => {
                const zpl = generarZPL();
                mostrarPreviewInline(zpl);
            });
        }
    });
    
    // Agregar listeners para los checkboxes de encabezado y modo negro
    document.getElementById('chkInversion').addEventListener('change', () => {
        if (modoActual === 'tabEtiquetaLibre') {
            debouncePreview(() => {
                const zpl = generarZPL();
                mostrarPreviewInline(zpl);
            });
        }
    });
    
    // Nota: chkEncabezado ya tiene onchange="toggleEncabezado()" en el HTML
    // Pero agregamos también aquí para actualizar el preview
    const chkEncabezado = document.getElementById('chkEncabezado');
    if (chkEncabezado) {
        chkEncabezado.addEventListener('change', () => {
            if (modoActual === 'tabEtiquetaLibre') {
                debouncePreview(() => {
                    const zpl = generarZPL();
                    mostrarPreviewInline(zpl);
                });
            }
        });
    }
    
    initDropZone();
    actualizarModoEditor();
    actualizarTamanoBaseEditor();
    const inputTamInicial = document.getElementById('inputTamanoFuente');
    if (inputTamInicial) inputTamInicial.value = parseInt(document.getElementById('tamano').value) || 100;

    // Al perder el foco, si el editor quedó totalmente vacío, limpiamos residuos (ej. <br> sueltos)
    const editorTexto = document.getElementById('textoEtiqueta');
    if (editorTexto) {
        editorTexto.addEventListener('blur', () => {
            if (editorTexto.innerText.trim() === '') editorTexto.innerHTML = '';
        });
    }

    validar();
};

function popularDatalistIC() {
    const datalist = document.getElementById('listaProductosIC');
    if (!datalist || !baseDeProductos) return;

    datalist.innerHTML = '';
    Object.values(baseDeProductos).flat().forEach(p => {
        const option = document.createElement('option');
        option.value = p.cod;
        option.textContent = p.desc;
        datalist.appendChild(option);
    });
}

/* ==========================================================================
   SEGURIDAD Y VALIDACIONES
   ========================================================================== */
function verificarPasswordImpresora() {
    const select = document.getElementById('printerIp');
    const esG8 = select.value === "10.54.204.153";
    toggleModoG8(esG8);
    actualizarEstadoImpresora(select.value);
    if (!MODO_RESTRINGIDO) {
        ultimaImpresora = select.value;
        return;
    }
    if (select.value !== "" && select.value !== ultimaImpresora) {
        mostrarModal();
    }
}

function actualizarEstadoImpresora(ip) {
    const dot  = document.getElementById('printerStatusDot');
    const text = document.getElementById('printerStatusText');
    if (!dot || !text) return;

    if (!ip) {
        dot.style.background  = 'var(--disabled-text)';
        text.textContent      = 'Sin seleccionar';
        text.style.color      = 'var(--disabled-text)';
        return;
    }

    // Estado: verificando
    dot.style.background = '#f0a500';
    text.textContent     = 'Verificando...';
    text.style.color     = '#f0a500';

    fetch(`http://${ip}/`, { method: 'GET', mode: 'no-cors', signal: AbortSignal.timeout(2500) })
        .then(() => {
            dot.style.background = '#28a745';
            text.textContent     = 'En línea';
            text.style.color     = '#28a745';
        })
        .catch(() => {
            dot.style.background = 'var(--error-color)';
            text.textContent     = 'Sin respuesta';
            text.style.color     = 'var(--error-color)';
        });
}

/* Muestra/oculta el tab G8 y los tabs normales según la impresora seleccionada */
function toggleModoG8(activar) {
    const tabsNormales = document.querySelectorAll('.tab-btn:not(.tab-btn-g8)');
    const tabG8Btn = document.querySelector('.tab-btn-g8');

    if (activar) {
        // Ocultar tabs normales
        tabsNormales.forEach(btn => btn.classList.add('hidden'));
        tabG8Btn.classList.remove('hidden');
        // Activar tab G8 programáticamente
        activarTabProgramaticamente('tabModoG8');
        tabG8Btn.classList.add('active');
    } else {
        // Restaurar tabs normales
        tabsNormales.forEach(btn => btn.classList.remove('hidden'));
        tabG8Btn.classList.add('hidden');
        // Volver al tab por defecto si estábamos en G8
        if (modoActual === 'tabModoG8') {
            activarTabProgramaticamente('tabEtiquetaLibre');
            tabsNormales[0].classList.add('active');
        }
    }
}

function validarPassword() {
    const passInput = document.getElementById('passImpresora');
    const select = document.getElementById('printerIp');
    const config = CONFIG_IMPRESORAS[select.value];

    if (config && passInput.value === config.clave) {
        ultimaImpresora = select.value;
        cerrarModal();
    } else {
        alert("❌ Contraseña incorrecta");
    }
}

function validarSeguridad() {
    const inputCopias = document.getElementById('copias');
    const btnImprimir = document.getElementById('btnImprimir');
    const num = parseInt(inputCopias.value);

    if (num > 10 || num < 1 || isNaN(num)) {
        inputCopias.style.borderColor = "var(--error-color)";
        btnImprimir.disabled = true;
        btnImprimir.innerText = "MÁXIMO 10 COPIAS";
    } else {
        inputCopias.style.borderColor = "var(--border-color)";
        btnImprimir.disabled = false;
        btnImprimir.innerText = "IMPRIMIR ETIQUETA";
    }
}

function aplicarReglasTextoEtiquetaLibre() {
    const editor = document.getElementById('textoEtiqueta');
    const size = parseInt(document.getElementById('tamano').value);
    if (!editor) return;

    if (size === 210) {
        // Extra Grande: una sola linea de hasta 15 caracteres.
        // El bloqueo de Enter se hace en manejarKeydownEditor(); acá solo
        // sanitizamos casos como pegado de texto con saltos de línea o exceso de largo.
        editor.classList.add('editor-una-linea');
        const tieneSaltos = /[\r\n]/.test(editor.innerText);
        const excedeLargo = editor.innerText.length > 15;
        if (tieneSaltos || excedeLargo) {
            let texto = editor.innerText.replace(/[\r\n]+/g, ' ').slice(0, 15);
            editor.innerText = texto; // en este caso límite se pierde el formato del sobrante
        }
    } else {
        editor.classList.remove('editor-una-linea');
    }
}

function actualizarFeedbackEtiquetaLibre() {
    const editor = document.getElementById('textoEtiqueta');
    const statusEtiqueta = document.getElementById('statusEtiqueta');
    if (!editor || !statusEtiqueta) return;

    if (modoActual !== 'tabEtiquetaLibre') {
        statusEtiqueta.innerText = '';
        editor.style.borderColor = 'var(--border)';
        return;
    }

    const size = parseInt(document.getElementById('tamano').value);
    actualizarTamanoBaseEditor();

    if (size === 210) {
        const largo = editor.innerText.length;
        const llegoLimite = largo >= 15;
        editor.setAttribute('data-placeholder', 'EXTRA GRANDE: UNA LINEA, MAX 15');
        statusEtiqueta.innerText = llegoLimite
            ? 'Limite alcanzado: 15 caracteres en Extra Grande.'
            : `Extra Grande: ${largo}/15 caracteres (sin saltos de linea).`;
        statusEtiqueta.style.color = llegoLimite ? 'var(--error-color)' : 'var(--text-label)';
        editor.style.borderColor = llegoLimite ? 'var(--error-color)' : 'var(--border)';
        return;
    }

    editor.setAttribute('data-placeholder', 'ESCRIBA AQUÍ...');
    statusEtiqueta.innerText = 'Saltos de línea permitidos. Seleccioná texto para aplicar negrita, cursiva, subrayado, fuente o alineación.';
    statusEtiqueta.style.color = 'var(--text-label)';
    editor.style.borderColor = 'var(--border)';
}

/* Bloquea Enter cuando el tamaño es "Extra Grande" (una sola línea permitida) */
function manejarKeydownEditor(evt) {
    const size = parseInt(document.getElementById('tamano').value);
    if (size === 210 && evt.key === 'Enter') {
        evt.preventDefault();
    }
}

function validar() {
    const btnImprimir = document.getElementById('btnImprimir');

    // Mantiene la validacion de copias para todos los modos.
    validarSeguridad();

    // En modo etiqueta libre, exige contenido para habilitar impresion.
    if (modoActual === 'tabEtiquetaLibre') {
        aplicarReglasTextoEtiquetaLibre();
        actualizarFeedbackEtiquetaLibre();
        const texto = document.getElementById('textoEtiqueta').innerText.trim();
        if (!texto) {
            btnImprimir.disabled = true;
            btnImprimir.innerText = 'INGRESE CONTENIDO';
        }
        // Actualizar preview inline con debounce (espera a que dejes de escribir)
        debouncePreview(() => {
            const zpl = generarZPL();
            mostrarPreviewInline(zpl);
        });
    } else {
        actualizarFeedbackEtiquetaLibre();
    }
}

function mostrarModal() { document.getElementById('modalSeguridad').classList.remove('hidden'); }
function cerrarModal() { document.getElementById('modalSeguridad').classList.add('hidden'); }
function cancelarSeleccion() {
    document.getElementById('printerIp').value = ultimaImpresora;
    cerrarModal();
}

/* ==========================================================================
   LÓGICA DE INTERFAZ Y UI
   ========================================================================== */
function toggleEncabezado() {
    const section = document.getElementById('sectionEncabezado');
    section.classList.toggle('hidden', !document.getElementById('chkEncabezado').checked);
}

function cargarProductos() {
    const linea = document.getElementById('selectLinea').value;
    const combo = document.getElementById('selectProducto');
    combo.innerHTML = '<option value="">-- Seleccione un producto --</option>';
    if (linea && baseDeProductos[linea]) {
        baseDeProductos[linea].forEach(p => {
            let opt = document.createElement('option');
            opt.value = `${p.cod}|${p.desc}`;
            opt.text = `${p.cod} - ${p.desc}`;
            combo.appendChild(opt);
        });
    }
}

function autoCompletarDescripcion() {
    const codBusqueda = document.getElementById('icItem').value;
    const display = document.getElementById('icDescDisplay');

    if (!codBusqueda) {
        display.innerText = "";
        return;
    }

    const producto = Object.values(baseDeProductos).flat().find(p => p.cod === codBusqueda);
    if (producto) {
        display.innerText = producto.desc;
        display.style.color = "var(--primary-color)";
    } else {
        display.innerText = "Código no encontrado";
        display.style.color = "var(--error-color)";
    }
}

function toggleDarkMode() {
    const html = document.documentElement;
    const isDark = html.getAttribute('data-theme') === 'dark';
    html.setAttribute('data-theme', isDark ? 'light' : 'dark');
    document.getElementById('theme-icon').innerText = isDark ? '🌙' : '☀️';
    localStorage.setItem('theme', isDark ? 'light' : 'dark');
}

/* ==========================================================================
   TOOLBAR DEL EDITOR: negrita / cursiva / subrayado / fuente / alineación
   ========================================================================== */
function guardarSeleccionEditor() {
    const editor = document.getElementById('textoEtiqueta');
    const sel = window.getSelection();
    if (sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
        seleccionEditorGuardada = sel.getRangeAt(0).cloneRange();
    }
}

function restaurarSeleccionEditor() {
    if (!seleccionEditorGuardada) return;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(seleccionEditorGuardada);
}

function aplicarFormato(comando) {
    const editor = document.getElementById('textoEtiqueta');
    editor.focus();
    document.execCommand(comando, false, null);
    actualizarEstadoBotones();
    validar();
}

function aplicarAlineacion(direccion) {
    const editor = document.getElementById('textoEtiqueta');
    editor.focus();
    const comando = direccion === 'left' ? 'justifyLeft' : (direccion === 'right' ? 'justifyRight' : 'justifyCenter');
    document.execCommand(comando, false, null);
    actualizarEstadoBotones();
    validar();
}

function aplicarFuente() {
    const editor = document.getElementById('textoEtiqueta');
    const select = document.getElementById('selectFuente');
    const fuente = FUENTES_ETIQUETA[select.value] || FUENTES_ETIQUETA.sans;

    editor.focus();
    restaurarSeleccionEditor();

    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) {
        // Aplica la fuente solo a la parte seleccionada
        document.execCommand('fontName', false, fuente);
    } else {
        // Sin selección: cambia la fuente predeterminada de todo el editor
        editor.style.fontFamily = fuente;
    }
    validar();
}

/* Tamaño de fuente (en "dots" de impresión, el mismo dominio que usa el
   resto del sistema para armar el ZPL/bitmap) para una selección de texto,
   independiente del tamaño general de la etiqueta. Sube/baja de a
   PASO_FUENTE_TEXTO dots por click.

   OJO: el tamaño real de impresión (60–210+ dots) es mucho más grande que
   cualquier fuente razonable para escribir en pantalla. Por eso el valor
   real se guarda aparte (en data-print-size) y en pantalla se muestra
   escalado por ESCALA_EDITOR_FUENTE, proporcional al tamaño base de la
   etiqueta — así un texto "más grande" se ve más grande en el editor sin
   ocupar todo el cuadro de texto. */
const PASO_FUENTE_TEXTO = 6;
const FUENTE_TEXTO_MIN = 14;
const FUENTE_TEXTO_MAX = 400;
const ESCALA_EDITOR_FUENTE = 0.2;

function tamanoVisualDesdeImpresion(printPx) {
    return Math.max(9, Math.round(printPx * ESCALA_EDITOR_FUENTE));
}

/* Ajusta el tamaño de fuente BASE del editor (el que se usa cuando no hay
   ningún span con tamaño propio) para que sea proporcional al tamaño de
   etiqueta elegido, en vez de un tamaño fijo sin relación con la impresión. */
function actualizarTamanoBaseEditor() {
    const editor = document.getElementById('textoEtiqueta');
    if (!editor) return;
    const tamanoBase = parseInt(document.getElementById('tamano').value) || 100;
    editor.style.fontSize = `${tamanoVisualDesdeImpresion(tamanoBase)}px`;
}

function obtenerTamanoFuenteEnCursor() {
    const editor = document.getElementById('textoEtiqueta');
    const tamanoBase = parseInt(document.getElementById('tamano').value) || 100;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return tamanoBase;

    let nodo = sel.getRangeAt(0).startContainer;
    if (nodo.nodeType === Node.TEXT_NODE) nodo = nodo.parentElement;

    while (nodo && nodo !== editor) {
        if (nodo.dataset && nodo.dataset.printSize) {
            const px = parseFloat(nodo.dataset.printSize);
            if (!isNaN(px)) return px;
        }
        nodo = nodo.parentElement;
    }
    return tamanoBase;
}

/* Envuelve el contenido actualmente seleccionado dentro del editor en un
   <span> propio (preservando negrita/cursiva/subrayado internos), sin
   depender de execCommand('fontSize'): ese truco crea etiquetas <font
   size="7"> con un tamaño gigante por defecto del navegador que a veces no
   se reemplazaban a tiempo, causando texto desproporcionadamente grande.
   Además, deja la selección apuntando al span recién creado para poder
   seguir aplicando cambios sin volver a seleccionar el texto. */
function envolverSeleccionEnSpan(editor, aplicarEstilo) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;

    const range = sel.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return null;

    const span = document.createElement('span');
    aplicarEstilo(span);

    try {
        const contenido = range.extractContents();
        span.appendChild(contenido);
        range.insertNode(span);
    } catch (e) {
        return null;
    }

    const nuevoRango = document.createRange();
    nuevoRango.selectNodeContents(span);
    sel.removeAllRanges();
    sel.addRange(nuevoRango);

    return span;
}

/* True si la selección actual coincide EXACTAMENTE con un <span> que
   nosotros mismos creamos solo para controlar el tamaño de fuente (así, al
   clickear A+/A− varias veces seguidas sobre lo mismo, reutilizamos ese
   span en vez de ir anidando uno nuevo dentro de otro en cada click). */
function obtenerSpanDeTamanoSeleccionado(editor, range) {
    let nodo = range.commonAncestorContainer;
    if (nodo.nodeType === Node.TEXT_NODE) nodo = nodo.parentElement;
    if (!nodo || nodo === editor || nodo.tagName !== 'SPAN') return null;
    if (!nodo.dataset || !nodo.dataset.printSize) return null;

    return range.toString() === nodo.textContent ? nodo : null;
}

/* Aplica el tamaño de impresión (en dots) a un span: guarda el valor real
   en data-print-size (usado al armar el bitmap) y muestra en pantalla la
   versión escalada, proporcional al resto del editor. */
function aplicarTamanoImpresionASpan(span, printPx) {
    span.dataset.printSize = printPx;
    span.style.fontSize = `${tamanoVisualDesdeImpresion(printPx)}px`;
}

/* Aplica un tamaño de impresión (dots) a la selección actual, reutilizando
   un span existente si corresponde. Devuelve true si se pudo aplicar. */
function aplicarTamanoATextoSeleccionado(nuevo) {
    const editor = document.getElementById('textoEtiqueta');
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;

    const range = sel.getRangeAt(0);
    const spanExistente = obtenerSpanDeTamanoSeleccionado(editor, range);
    if (spanExistente) {
        aplicarTamanoImpresionASpan(spanExistente, nuevo);
        const nuevoRango = document.createRange();
        nuevoRango.selectNodeContents(spanExistente);
        sel.removeAllRanges();
        sel.addRange(nuevoRango);
    } else {
        envolverSeleccionEnSpan(editor, (span) => aplicarTamanoImpresionASpan(span, nuevo));
    }
    return true;
}

/* Cuando NO hay texto seleccionado, prepara un punto de inserción con el
   tamaño elegido para que lo próximo que el usuario escriba salga con ese
   tamaño (igual que al elegir un tamaño en Word/Google Docs antes de
   escribir). Usa un span con un caracter invisible (ancho cero) adentro,
   truco estándar para "recordar" un estilo de escritura en contenteditable. */
function establecerTamanoDeEscrituraActual(nuevo) {
    const editor = document.getElementById('textoEtiqueta');
    const sel = window.getSelection();

    let range;
    if (sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        range = sel.getRangeAt(0);
        range.collapse(true);
    } else {
        // No había un cursor válido dentro del editor: lo colocamos al final.
        range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
    }

    const span = document.createElement('span');
    aplicarTamanoImpresionASpan(span, nuevo);
    span.appendChild(document.createTextNode('\u200B'));
    range.insertNode(span);

    // Deja el cursor DESPUÉS del marcador invisible, todavía adentro del
    // span, para que lo próximo que se tipee se agregue ahí con ese tamaño.
    const nuevoRango = document.createRange();
    nuevoRango.setStart(span.firstChild, 1);
    nuevoRango.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nuevoRango);
}

function cambiarTamanoFuente(direccion) {
    const editor = document.getElementById('textoEtiqueta');
    editor.focus();

    const sel = window.getSelection();
    const actual = obtenerTamanoFuenteEnCursor();
    const nuevo = Math.min(FUENTE_TEXTO_MAX, Math.max(FUENTE_TEXTO_MIN, actual + direccion * PASO_FUENTE_TEXTO));

    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
        aplicarTamanoATextoSeleccionado(nuevo);
    } else {
        establecerTamanoDeEscrituraActual(nuevo);
    }

    actualizarEstadoBotones();
    validar();
}

/* Aplica el valor tipeado en el input numérico del toolbar: si hay texto
   seleccionado, se lo aplica; si no, queda "armado" para lo próximo que se
   escriba (usa la última selección/posición de cursor guardada, ya que al
   hacer click en el input se pierde el foco del editor). */
function establecerTamanoFuenteDesdeInput() {
    const editor = document.getElementById('textoEtiqueta');
    const input = document.getElementById('inputTamanoFuente');

    let nuevo = parseInt(input.value);
    if (isNaN(nuevo)) nuevo = parseInt(document.getElementById('tamano').value) || 100;
    nuevo = Math.min(FUENTE_TEXTO_MAX, Math.max(FUENTE_TEXTO_MIN, nuevo));
    input.value = nuevo;

    editor.focus();
    restaurarSeleccionEditor();

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
        aplicarTamanoATextoSeleccionado(nuevo);
    } else {
        establecerTamanoDeEscrituraActual(nuevo);
    }

    actualizarEstadoBotones();
    validar();
}

function actualizarEstadoBotones() {
    const marcar = (id, activo) => {
        const btn = document.getElementById(id);
        if (btn) btn.classList.toggle('active', !!activo);
    };
    try {
        marcar('btnBold', document.queryCommandState('bold'));
        marcar('btnItalic', document.queryCommandState('italic'));
        marcar('btnUnderline', document.queryCommandState('underline'));
        const izq = document.queryCommandState('justifyLeft');
        const der = document.queryCommandState('justifyRight');
        marcar('btnAlignLeft', izq);
        marcar('btnAlignRight', der);
        marcar('btnAlignCenter', !izq && !der);
    } catch (e) {
        // queryCommandState puede fallar si el editor no tiene el foco
    }

    // Muestra en tiempo real el tamaño de fuente del punto donde está el
    // cursor o de la selección actual (sin pisar lo que el usuario esté
    // tipeando a mano en el input).
    const inputTam = document.getElementById('inputTamanoFuente');
    if (inputTam && document.activeElement !== inputTam) {
        inputTam.value = Math.round(obtenerTamanoFuenteEnCursor());
    }
}

/* Alterna entre "Modo GFA" (editor con formato: negrita/cursiva/subrayado/fuente/alineación,
   se imprime como imagen) y "Modo ZPL" (texto plano nativo del comando ^A0, sin formato). */
function actualizarModoEditor() {
    const usarGFA = document.getElementById('chkModoGFA').checked;
    const toolbar = document.getElementById('editorToolbar');
    const info = document.getElementById('modoEditorInfo');

    toolbar.classList.toggle('toolbar-disabled', !usarGFA);
    toolbar.querySelectorAll('.toolbar-btn, .toolbar-select, .toolbar-input-size').forEach(el => {
        el.disabled = !usarGFA;
    });

    if (info) {
        info.innerText = usarGFA
            ? '(se imprime como imagen, respeta el formato aplicado)'
            : '(texto plano, sin formato — más liviano y compatible)';
    }

    validar();
}

/* ==========================================================================
   RENDERIZADO DEL EDITOR ENRIQUECIDO A BITMAP (para incrustar como ^GFA en el ZPL)
   ========================================================================== */

/* Recorre el DOM del editor y devuelve una lista plana de "runs" de texto
   con su estilo (negrita/cursiva/subrayado/fuente) y la alineación heredada
   del párrafo/línea al que pertenecen. */
function extraerRunsDelEditor(editor) {
    const runs = [];
    let esPrimerNodo = true;

    function alineacionDe(el) {
        const ta = el.style && el.style.textAlign;
        return (ta === 'left' || ta === 'center' || ta === 'right') ? ta : null;
    }

    function recorrer(nodo, estilo, align) {
        nodo.childNodes.forEach(hijo => {
            if (hijo.nodeType === Node.TEXT_NODE) {
                if (hijo.textContent !== '') {
                    runs.push({ texto: hijo.textContent, bold: estilo.bold, italic: estilo.italic, underline: estilo.underline, font: estilo.font, fontSize: estilo.fontSize, align, nuevoParrafo: false });
                }
                return;
            }
            if (hijo.nodeType !== Node.ELEMENT_NODE) return;

            const tag = hijo.tagName.toLowerCase();
            if (tag === 'br') {
                runs.push({ texto: '', bold: false, italic: false, underline: false, font: estilo.font, fontSize: estilo.fontSize, align, nuevoParrafo: true });
                return;
            }

            const esBloque = (tag === 'div' || tag === 'p');
            const alignHijo = alineacionDe(hijo) || align;
            // El tamaño REAL de impresión se guarda en data-print-size (ver
            // cambiarTamanoFuente); el style.fontSize es solo la versión
            // escalada para que se vea proporcional en pantalla.
            const fontSizeReal = hijo.dataset && hijo.dataset.printSize ? parseFloat(hijo.dataset.printSize) : null;
            const estiloHijo = {
                bold: estilo.bold || tag === 'b' || tag === 'strong' || (hijo.style && (hijo.style.fontWeight === 'bold' || parseInt(hijo.style.fontWeight) >= 600)),
                italic: estilo.italic || tag === 'i' || tag === 'em' || (hijo.style && hijo.style.fontStyle === 'italic'),
                underline: estilo.underline || tag === 'u' || (hijo.style && hijo.style.textDecorationLine && hijo.style.textDecorationLine.includes('underline')) || (hijo.style && hijo.style.textDecoration && hijo.style.textDecoration.includes('underline')),
                font: (tag === 'font' && hijo.getAttribute('face')) ? hijo.getAttribute('face') : ((hijo.style && hijo.style.fontFamily) ? hijo.style.fontFamily : estilo.font),
                fontSize: (fontSizeReal && !isNaN(fontSizeReal)) ? fontSizeReal : estilo.fontSize
            };

            if (esBloque && runs.length > 0 && !esPrimerNodo) {
                runs.push({ texto: '', bold: false, italic: false, underline: false, font: estiloHijo.font, fontSize: estiloHijo.fontSize, align: alignHijo, nuevoParrafo: true });
            }
            esPrimerNodo = false;
            recorrer(hijo, estiloHijo, alignHijo);
        });
    }

    const alignRaiz = alineacionDe(editor) || 'center';
    recorrer(editor, { bold: false, italic: false, underline: false, font: editor.style.fontFamily || FUENTES_ETIQUETA.sans, fontSize: null }, alignRaiz);
    return runs;
}

/* Agrupa los runs planos en párrafos (líneas lógicas) según los cortes marcados */
function agruparEnParrafos(runs) {
    const parrafos = [];
    let actual = { align: null, runs: [] };
    runs.forEach(r => {
        if (r.nuevoParrafo) {
            parrafos.push(actual);
            actual = { align: r.align, runs: [] };
            return;
        }
        if (actual.align === null) actual.align = r.align;
        actual.runs.push(r);
    });
    parrafos.push(actual);
    return parrafos.length ? parrafos : [{ align: 'center', runs: [] }];
}

function construirFontCSS(estilo, size, fuentePorDefecto) {
    const familia = estilo.font || fuentePorDefecto;
    const tam = (estilo.fontSize && estilo.fontSize > 0) ? estilo.fontSize : size;
    const partes = [];
    if (estilo.italic) partes.push('italic');
    if (estilo.bold) partes.push('bold');
    partes.push(`${tam}px`);
    partes.push(familia);
    return partes.join(' ');
}

/* Envuelve (word-wrap) un párrafo en varias líneas de acuerdo al ancho máximo disponible.
   A diferencia del modo ZPL nativo (que sí fuerza mayúsculas), en modo GFA el
   texto se imprime tal cual lo escribió el usuario, respetando mayúsculas/minúsculas. */
function envolverParrafo(ctx, parrafo, maxWidth, size, fuentePorDefecto) {
    const tokens = [];
    parrafo.runs.forEach(run => {
        // \u200B es el marcador invisible que usamos para "recordar" el tamaño
        // elegido mientras se escribe sin selección; no debe imprimirse.
        const texto = (run.texto || '').replace(/\u200B/g, '');
        texto.split(/(\s+)/).filter(p => p !== '').forEach(parte => {
            tokens.push({ texto: parte, bold: run.bold, italic: run.italic, underline: run.underline, font: run.font, fontSize: run.fontSize });
        });
    });

    const lineas = [];
    let lineaActual = [];
    let anchoActual = 0;

    tokens.forEach(tok => {
        ctx.font = construirFontCSS(tok, size, fuentePorDefecto);
        const ancho = ctx.measureText(tok.texto).width;
        const esEspacio = /^\s+$/.test(tok.texto);

        if (esEspacio) {
            if (lineaActual.length === 0) return; // no iniciar línea con un espacio
            if (anchoActual + ancho > maxWidth) {
                lineas.push(lineaActual);
                lineaActual = [];
                anchoActual = 0;
                return;
            }
            lineaActual.push(tok);
            anchoActual += ancho;
            return;
        }

        if (anchoActual + ancho > maxWidth && lineaActual.length > 0) {
            lineas.push(lineaActual);
            lineaActual = [];
            anchoActual = 0;
        }
        lineaActual.push(tok);
        anchoActual += ancho;
    });
    lineas.push(lineaActual);
    return lineas;
}

/* Genera un canvas monocromo con el contenido del editor, respetando negrita,
   cursiva, subrayado, fuente, tamaño y alineación de cada línea/párrafo. */
function generarBitmapEtiqueta(editor, size, maxWidth, fuentePorDefecto) {
    const runs = extraerRunsDelEditor(editor);
    const parrafos = agruparEnParrafos(runs);

    const canvasMedida = document.createElement('canvas');
    const ctxMedida = canvasMedida.getContext('2d');

    // Margen interno para que el texto alineado a izquierda/derecha no quede
    // pegado al borde del bitmap ni se corte al imprimir (se vio recortada la
    // primera letra en pruebas de impresión real, por eso el margen es generoso).
    const paddingH = Math.max(18, Math.round(size * 0.16));
    const anchoUtil = maxWidth - (paddingH * 2);

    const lineasFinal = [];
    parrafos.forEach(p => {
        const alignParrafo = p.align || 'center';
        envolverParrafo(ctxMedida, p, anchoUtil, size, fuentePorDefecto).forEach(l => {
            // Cada línea usa como alto el tamaño de fuente más grande que contenga
            // (puede haber texto con tamaño personalizado distinto al general).
            const tamMax = l.reduce((m, tok) => Math.max(m, (tok.fontSize && tok.fontSize > 0) ? tok.fontSize : size), size);
            lineasFinal.push({ tokens: l, align: alignParrafo, alto: Math.round(tamMax * 1.25) });
        });
    });

    const alturaMinima = Math.round(size * 1.25);
    const altoTotal = Math.max(alturaMinima, lineasFinal.reduce((acc, l) => acc + l.alto, 0));
    const canvas = document.createElement('canvas');
    canvas.width = maxWidth;
    canvas.height = altoTotal;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    ctx.textBaseline = 'alphabetic';

    let yCursor = 0;
    lineasFinal.forEach(linea => {
        let anchoLinea = 0;
        linea.tokens.forEach(tok => {
            ctx.font = construirFontCSS(tok, size, fuentePorDefecto);
            anchoLinea += ctx.measureText(tok.texto).width;
        });

        let x;
        if (linea.align === 'left') x = paddingH;
        else if (linea.align === 'right') x = maxWidth - paddingH - anchoLinea;
        else x = (maxWidth - anchoLinea) / 2;

        const yBase = yCursor + Math.round(linea.alto * 0.82);

        linea.tokens.forEach(tok => {
            ctx.font = construirFontCSS(tok, size, fuentePorDefecto);
            ctx.fillText(tok.texto, x, yBase);
            // Refuerza levemente el trazo (stroke fino sobre el mismo texto) para
            // que los bordes antialiaseados de trazos finos (letras chicas,
            // cursivas, etc.) no queden tan claros que la binarización los
            // termine descartando como "blanco" al imprimir.
            const tamTokTrazo = (tok.fontSize && tok.fontSize > 0) ? tok.fontSize : size;
            ctx.lineWidth = Math.max(0.6, tamTokTrazo * 0.02);
            ctx.strokeStyle = '#000';
            ctx.strokeText(tok.texto, x, yBase);
            const anchoTok = ctx.measureText(tok.texto).width;
            if (tok.underline && tok.texto.trim() !== '') {
                const tamTok = (tok.fontSize && tok.fontSize > 0) ? tok.fontSize : size;
                const grosor = Math.max(1, Math.round(tamTok * 0.05));
                ctx.fillRect(x, yBase + Math.round(tamTok * 0.12), anchoTok, grosor);
            }
            x += anchoTok;
        });

        yCursor += linea.alto;
    });

    return canvas;
}

/* Rota un canvas 90° en sentido horario (usado para el modo Horizontal) */
function rotarCanvas90(canvasOrigen) {
    const w = canvasOrigen.width, h = canvasOrigen.height;
    const destino = document.createElement('canvas');
    destino.width = h;
    destino.height = w;
    const ctx = destino.getContext('2d');
    // Al ser una rotación de exactamente 90°, cada pixel de origen mapea 1 a 1
    // en el destino: desactivar el suavizado evita que el navegador interpole
    // (difumine) los bordes del texto, lo que en modo Horizontal hacía que el
    // texto se viera más clarito/entrecortado al imprimir.
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, destino.width, destino.height);
    ctx.translate(destino.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(canvasOrigen, 0, 0);
    return destino;
}

/* Umbral de binarización (0-255) para convertir el bitmap de texto a blanco y
   negro puro. Se usa un valor generoso (bien por encima de la mitad) porque
   los bordes antialiaseados de trazos finos quedan en tonos grises claros;
   con un umbral bajo esos bordes se perdían (quedaban blancos) y el texto
   se imprimía cortado/desvaído, sobre todo en fuentes chicas y en modo
   Horizontal (que además pasa por una rotación adicional). */
const UMBRAL_BINARIZACION_TEXTO = 190;

/* Convierte un canvas monocromo (blanco/negro) al formato hexadecimal ^GFA de ZPL.
   NO se usa ningún código de compresión de fila (ni "," ni ":"): en ZPL la
   coma en realidad significa "rellenar el resto de la fila con blanco" (no
   "repetir la fila anterior" como se había asumido antes), así que usarla
   para filas que coincidían con la anterior pero NO estaban en blanco
   terminaba borrando contenido real — esa era la causa de las franjas
   blancas cortando el texto, sobre todo en modo Horizontal. Emitir siempre
   la fila completa sin comprimir es más pesado en bytes pero 100% seguro. */
function canvasAGFA(canvas) {
    const ctx = canvas.getContext('2d');
    const width = canvas.width, height = canvas.height;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const bytesPerRow = Math.ceil(width / 8);
    let hexData = '';

    for (let y = 0; y < height; y++) {
        for (let bx = 0; bx < bytesPerRow; bx++) {
            let byte = 0;
            for (let bit = 0; bit < 8; bit++) {
                const px = bx * 8 + bit;
                if (px >= width) break;
                const idx = (y * width + px) * 4;
                const luma = pixels[idx] * 0.299 + pixels[idx + 1] * 0.587 + pixels[idx + 2] * 0.114;
                if (luma < UMBRAL_BINARIZACION_TEXTO) byte |= (1 << (7 - bit));
            }
            hexData += byte.toString(16).padStart(2, '0').toUpperCase();
        }
    }

    const totalBytes = bytesPerRow * height;
    return { gfa: `^GFA,${totalBytes},${totalBytes},${bytesPerRow},${hexData}`, width, height };
}

/* Calcula el bitmap del texto principal y su posición (FO) dentro de la etiqueta.
   Se usa tanto para generar el ZPL final como para el preview simulado, así
   ambos quedan siempre consistentes entre sí. */
function calcularBitmapYPosicionTexto(editorTexto, size, orient) {
    const fuenteSel = document.getElementById('selectFuente');
    const fuenteBase = FUENTES_ETIQUETA[fuenteSel ? fuenteSel.value : 'sans'] || FUENTES_ETIQUETA.sans;
    const maxWidth = orient === 'V' ? 772 : 1180;

    let bitmap = generarBitmapEtiqueta(editorTexto, size, maxWidth, fuenteBase);
    if (orient !== 'V') bitmap = rotarCanvas90(bitmap);

    let fx, fy;
    if (orient === 'V') {
        fx = 20;
        fy = Math.max(0, Math.round(640 - bitmap.height / 2));
    } else {
        fy = 20;
        fx = Math.max(0, Math.round(380 - bitmap.width / 2));
    }
    return { bitmap, fx, fy };
}

/* ==========================================================================
   GENERACIÓN DE CÓDIGO ZPL
   ========================================================================== */
function generarZPL() {
    if (modoActual === 'tabEtiquetaLibre') {
        const editorTexto = document.getElementById('textoEtiqueta');
        const size = parseInt(document.getElementById('tamano').value);
        const orient = document.getElementById('orientacion').value;
        const modoInvertido = document.getElementById('chkInversion').checked;

        let zpl = `^XA^CI28^PW812^LL1218`;
        if (modoInvertido) zpl += `^FO0,0^GB812,1218,1218^FS`;

        if (document.getElementById('chkEncabezado').checked) {
            const val = document.getElementById('selectProducto').value;
            if (val) {
                const [cod, desc] = val.split('|');
                const f = document.getElementById('fechaEtiqueta').value.split('-').reverse().join('/');
                const txt = `${cod} ${desc} ${f}`;
                const r = modoInvertido ? "^FR" : "";

                if (orient === 'V') {
                    zpl += `^FO20,20^A0N,28,28${r}^FD${txt}^FS`;
                } else {
                    zpl += `^FO750,20^A0R,28,28${r}^FD${txt}^FS`;
                }
            }
        }

        if (editorTexto && editorTexto.innerText.trim()) {
            const usarGFA = document.getElementById('chkModoGFA').checked;
            const r = modoInvertido ? "^FR" : "";

            if (usarGFA) {
                // Modo GFA: el texto principal se renderiza como imagen (bitmap) para poder
                // respetar negrita, cursiva, subrayado, fuente y alineación por selección.
                const { bitmap, fx, fy } = calcularBitmapYPosicionTexto(editorTexto, size, orient);
                const { gfa } = canvasAGFA(bitmap);
                zpl += `^FO${fx},${fy}${r}${gfa}^FS`;
            } else {
                // Modo ZPL nativo: texto plano con el comando ^A0 (sin negrita/cursiva/
                // subrayado/fuente/alineación personalizada, tal como antes).
                const textoPlano = editorTexto.innerText.toUpperCase().trim();
                const nL = textoPlano.split('\n').length;
                if (orient === 'V') {
                    let pY = 640 - ((nL * size) / 2);
                    zpl += `^FO20,${pY}^A0N,${size},${size}^FB772,${nL},0,C${r}^FD${textoPlano.replace(/\n/g, '\\&')}^FS`;
                } else {
                    let pX = 380 - ((nL * size) / 2);
                    zpl += `^FO${pX},20^A0R,${size},${size}^FB1180,${nL},0,C${r}^FD${textoPlano.replace(/\n/g, '\\&')}^FS`;
                }
            }
        }
        return zpl + `^XZ`;
    } 
    
    if (modoActual === 'tabModoIC') {
        const itemLargo = document.getElementById('icItem').value;
        const loteRaw = document.getElementById('icLote').value.trim();
        const cant = document.getElementById('icCantidad').value.padStart(5, '0');
        const wo = document.getElementById('icWO').value;
        const vto = document.getElementById('icVto').value;

        if (!itemLargo || !loteRaw) return "";

        const loteCompleto = loteRaw.padStart(12, '0');
        const producto = Object.values(baseDeProductos).flat().find(p => p.cod === itemLargo);
        const desc = producto ? producto.desc.toUpperCase() : "";
        const itemCorto = itemLargo.length > 7 ? itemLargo.slice(-7) : itemLargo;
        const fab = new Date().toLocaleDateString('es-AR') + " " + new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
        const vtoShow = vto ? vto.split('-').reverse().join('/') : "";
        const barcodeData = `0${itemCorto}${loteCompleto}${cant}`;

        return `^XA^CI27^PW799^LL1199^LS0
^FT6,39^A0N,27,38^FH\\^CI28^FDINDUSTRIA ARGENTINA^FS^CI27
^FT428,39^A0N,27,35^FH\\^CI28^FDARCOR S.A.I.C. ^FS^CI27
^FT6,96^A0N,38,35^FH\\^CI28^FDPLANTA SAN JUAN ^FS^CI27
^FT10,154^A0N,29,28^FH\\^CI28^FDITEM LARGO: ${itemLargo} ^FS^CI27
^FT6,217^A0N,28,38^FH\\^CI28^FDITEM: ${itemCorto}^FS^CI27
^FT345,154^A0N,29,33^FH\\^CI28^FD${desc}^FS^CI27
^FT255,217^A0N,28,33^FH\\^CI28^FDCANTIDAD: ${parseInt(cant)}^FS^CI27
^FT499,217^A0N,28,33^FH\\^CI28^FDLOTE:${loteCompleto}^FS^CI27
^FT524,282^A0N,34,38^FH\\^CI28^FDWO:${wo}^FS^CI27
^FT0,282^A0N,34,33^FB163,1,9,R^FH\\^CI28^FDFECHA VTO ^FS^CI27
^FT10,346^A0N,34,33^FH\\^CI28^FDFecha de Fab: ${fab}^FS^CI27
^FT179,282^A0N,34,33^FH\\^CI28^FD${vtoShow}^FS^CI27
^FT524,346^A0N,34,33^FH\\^CI28^FDCARPETA: 0^FS^CI27
^FT98,1005^BXN,34,200,0,0,1,_,1^FH\\^FD${barcodeData}^FS
^FO30,1055^BY3^B2N,95,Y,N,Y^FD${barcodeData} ^FS^BY2
^PQ1,0,1,Y^XZ`;
    }

    if (modoActual === 'tabModoG8') {
        const codigoItem = document.getElementById('g8Item').value.trim().toUpperCase();
        const valorCantidad = document.getElementById('g8Cantidad').value.trim();
        const sucursal = (document.getElementById('g8Sucursal').value.trim() || '03487000').toUpperCase();
        const ubicacion = document.getElementById('g8Ubicacion').value.trim().toUpperCase();
        const lote = document.getElementById('g8Lote').value.trim();

        if (!codigoItem || !valorCantidad || !ubicacion) return "";

        // Convertimos la cantidad a número y fijamos 6 decimales
        const cantidadFormateada = parseFloat(valorCantidad).toFixed(6);

        return `^XA
                ^CI28
                ^PW812
                ^LL1218
                ^FO0,0^GB812,1218,812,B^FS
                ^FO550,120^A0B,300,280^FR^FD${ubicacion}^FS
                ^FO350,860^A0B,90,80^FR^FD${sucursal}^FS
                ^FO350,550^A0B,90,50^FR^FD${cantidadFormateada}^FS
                ^FO150,50^A0B,90,50^FR^FDL: ${lote}^FS
                ^FO100,560^A0B,180,120^FR^FD${codigoItem}^FS
                ^PQ1^PQ1
                ^XZ`;
    }
    
    if (modoActual === 'tabModoImagen') {
        if (!imagenActual || !imagenActual.zplGraphics) return "";
        
        const posX     = parseInt(document.getElementById('posicionX').value);
        const posY     = parseInt(document.getElementById('posicionY').value);
        const escala   = parseInt(document.getElementById('escalaImagen').value) / 100;
        const rotacion = parseInt(document.getElementById('rotacionImagen').value);

        // Usar GFA pre-calculado por el debounce si coincide con los parámetros actuales
        const usarPreCalc = imagenActual.zplGraphicsCurrent
            && imagenActual.currentEscala   === escala
            && imagenActual.currentRotacion === rotacion;

        const gfaFinal = usarPreCalc
            ? imagenActual.zplGraphicsCurrent
            : aplicarEscalaYRotacionAGFA(imagenActual.zplGraphics, escala, rotacion,
                                          imagenActual.dotW, imagenActual.dotH);

        // Dimensiones del GFA final para calcular el FO centrado
        const baseW = imagenActual.dotW || 400;
        const baseH = imagenActual.dotH || 400;
        let imgW = Math.min(Math.round(baseW * escala), 812);
        let imgH = Math.min(Math.round(baseH * escala), 1218);
        if (rotacion === 90 || rotacion === 270) { [imgW, imgH] = [imgH, imgW]; }

        // FO centrado: el punto elegido es el centro de la imagen
        const foX = Math.max(0, posX - Math.round(imgW / 2));
        const foY = Math.max(0, posY - Math.round(imgH / 2));

        return `^XA^PW812^LL1218^FO${foX},${foY}${gfaFinal}^FS^XZ`;
    }
    
    return "";
}

/* ==========================================================================
   MANEJO DE IMÁGENES - USAR API LABELARY CON CORS PROXY
   ========================================================================== */
async function cargarImagen() {
    const input = document.getElementById('imagenFile');
    const file = input.files[0];
    if (!file) return;
    await procesarArchivoImagen(file);
}

/* Procesa un File/Blob de imagen — punto único para input, drop y paste */
async function procesarArchivoImagen(file) {
    if (!file || !file.type.startsWith('image/')) {
        alert('El archivo no es una imagen válida.');
        return;
    }
    const reader = new FileReader();
    reader.onload = async (e) => {
        const img = new Image();
        img.onload = async () => {
            imagenActual = { src: e.target.result, file, procesando: true };
            actualizarPreviewImagen();
            // Marcar la drop zone como "tiene imagen"
            const dz = document.getElementById('dropZone');
            if (dz) {
                dz.classList.add('tiene-imagen');
                dz.querySelector('p').innerHTML =
                    `<strong>${file.name || 'Imagen pegada'}</strong><br>Soltá otra para reemplazar`;
                dz.querySelector('.drop-zone-icon').textContent = '✅';
            }
            try {
                const resultado = await procesarImagenALocal(img);
                imagenActual.zplGraphics = resultado.gfa;
                imagenActual.dotW = resultado.dotW;
                imagenActual.dotH = resultado.dotH;
                imagenActual.procesando = false;
                console.log(`✅ Imagen convertida (${resultado.dotW}×${resultado.dotH} dots). Tamaño: ${Math.round(resultado.gfa.length / 1024)}KB`);
                validar();
            } catch (err) {
                console.error('Error en proceso local:', err);
                alert('Error al procesar la imagen localmente.');
            }
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

/* Umbral de binarización: actualiza el label y reprocesa con debounce */
function onUmbralChange() {
    const val = parseInt(document.getElementById('umbralBinarizacion').value);
    const display = document.getElementById('umbralDisplay');
    let label = '';
    if (val <= 60)      label = 'Muy Claro';
    else if (val <= 70) label = 'Claro';
    else if (val <= 80) label = 'Óptimo alta resolución';
    else if (val <= 90) label = 'Oscuro';
    else                label = 'Muy Oscuro';
    display.innerText = `${val}% — ${label}`;

    // Preview visual INMEDIATO (solo redibuja el canvas con filtro CSS)
    if (imagenActual?.src) {
        const escala   = parseInt(document.getElementById('escalaImagen').value) / 100;
        const posX     = parseInt(document.getElementById('posicionX').value);
        const posY     = parseInt(document.getElementById('posicionY').value);
        const rotacion = parseInt(document.getElementById('rotacionImagen').value);
        dibujarPreviewCanvas(escala, posX, posY, rotacion);
    }

    if (!imagenActual?.src) return;
    // Reprocesar el GFA con el nuevo umbral (con debounce para no saturar)
    debounceGFA(() => {
        const imgEl = new Image();
        imgEl.onload = async () => {
            const resultado = await procesarImagenALocal(imgEl);
            if (imagenActual) {
                imagenActual.zplGraphics = resultado.gfa;
                imagenActual.zplGraphicsCurrent = null;
                validar();
                const info = document.getElementById('previewSizeInfo');
                if (info) {
                    const escala = parseInt(document.getElementById('escalaImagen').value) / 100;
                    let iW = Math.min(Math.round(resultado.dotW * escala), 812);
                    let iH = Math.min(Math.round(resultado.dotH * escala), 1218);
                    info.innerText = `${iW}×${iH} dots · ZPL ~${Math.round(resultado.gfa.length / 1024)}KB`;
                }
            }
        };
        imgEl.src = imagenActual.src;
    }, 500);
}

/* ── Drag & Drop ─────────────────────────────────────────────────────────── */
function initDropZone() {
    const dz = document.getElementById('dropZone');
    if (!dz) return;

    dz.addEventListener('click', () => document.getElementById('imagenFile').click());

    dz.addEventListener('dragover', (e) => {
        e.preventDefault();
        dz.classList.add('drag-over');
    });
    dz.addEventListener('dragleave', (e) => {
        if (!dz.contains(e.relatedTarget)) dz.classList.remove('drag-over');
    });
    dz.addEventListener('drop', async (e) => {
        e.preventDefault();
        dz.classList.remove('drag-over');
        const file = e.dataTransfer.files[0];
        if (file) await procesarArchivoImagen(file);
    });
}

/* ── Ctrl+V desde portapapeles (solo en tab Modo Imagen) ─────────────────── */
document.addEventListener('paste', async (e) => {
    if (modoActual !== 'tabModoImagen') return;

    const items = e.clipboardData?.items;
    if (!items) return;

    for (const item of items) {
        if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
                // Flash visual en la drop zone
                const dz = document.getElementById('dropZone');
                if (dz) {
                    dz.classList.add('paste-flash');
                    setTimeout(() => dz.classList.remove('paste-flash'), 500);
                }
                await procesarArchivoImagen(file);
            }
            break;
        }
    }
});
/* Reconstruye el bitmap del GFA aplicando escala y rotación en canvas.
   baseW/baseH son las dimensiones reales en dots de la imagen original. */
function aplicarEscalaYRotacionAGFA(gfaOriginal, escala, rotacionGrados, baseW, baseH) {
    if (escala === 1 && rotacionGrados === 0) return gfaOriginal;

    const match = gfaOriginal.match(/\^GFA,(\d+),(\d+),(\d+),([\s\S]*)/);
    if (!match) return gfaOriginal;

    const bytesPerRowOrig = parseInt(match[3]);
    const totalBytesOrig  = parseInt(match[2]);
    const hexData         = match[4];
    // Usar dimensiones reales si se pasaron; sino inferir desde BPR
    const anchoOrig = baseW  || bytesPerRowOrig * 8;
    const altoOrig  = baseH  || Math.ceil(totalBytesOrig / bytesPerRowOrig);

    // ── Expandir compresión de filas vacías (',') ──────────────────────────
    const rowZeros = "00".repeat(bytesPerRowOrig);
    let hexExpanded = "";
    for (const ch of hexData) {
        hexExpanded += (ch === ',') ? rowZeros : ch;
    }

    // ── Reconstruir bitmap original como ImageData en canvas ───────────────
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width  = anchoOrig;
    srcCanvas.height = altoOrig;
    const srcCtx = srcCanvas.getContext('2d');
    const imgData = srcCtx.createImageData(anchoOrig, altoOrig);
    for (let y = 0; y < altoOrig; y++) {
        for (let x = 0; x < anchoOrig; x++) {
            const byteIdx = y * bytesPerRowOrig + Math.floor(x / 8);
            const byteVal = parseInt(hexExpanded.substring(byteIdx * 2, byteIdx * 2 + 2), 16) || 0;
            const bit     = (byteVal >> (7 - (x % 8))) & 1;
            const val     = bit ? 0 : 255;
            const idx     = (y * anchoOrig + x) * 4;
            imgData.data[idx] = imgData.data[idx+1] = imgData.data[idx+2] = val;
            imgData.data[idx+3] = 255;
        }
    }
    srcCtx.putImageData(imgData, 0, 0);

    // ── Dimensiones tras escalar ───────────────────────────────────────────
    const nuevoAncho = Math.round(anchoOrig * escala);
    const nuevoAlto  = Math.round(altoOrig  * escala);

    // ── Canvas final con rotación (dimensiones ya intercambiadas si aplica) ─
    let cW = nuevoAncho, cH = nuevoAlto;
    if (rotacionGrados === 90 || rotacionGrados === 270) { cW = nuevoAlto; cH = nuevoAncho; }
    const MAX_W = 812, MAX_H = 1218;
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width  = Math.min(cW, MAX_W);
    finalCanvas.height = Math.min(cH, MAX_H);
    const ctx = finalCanvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);
    ctx.save();
    ctx.translate(finalCanvas.width / 2, finalCanvas.height / 2);
    ctx.rotate((rotacionGrados * Math.PI) / 180);
    // drawImage con interpolación bicúbica automática del navegador
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcCanvas, -nuevoAncho / 2, -nuevoAlto / 2, nuevoAncho, nuevoAlto);
    ctx.restore();

    // ── Convertir canvas final a GFA hex ──────────────────────────────────
    const finalPixels = ctx.getImageData(0, 0, finalCanvas.width, finalCanvas.height).data;
    const finalBPR = Math.ceil(finalCanvas.width / 8);
    let hexResult = "";
    for (let y = 0; y < finalCanvas.height; y++) {
        let rowHex = "";
        for (let bx = 0; bx < finalBPR; bx++) {
            let byte = 0;
            for (let bit = 0; bit < 8; bit++) {
                const px = bx * 8 + bit;
                if (px < finalCanvas.width) {
                    const i = (y * finalCanvas.width + px) * 4;
                    const brightness = (finalPixels[i] + finalPixels[i+1] + finalPixels[i+2]) / 3;
                    if (brightness < 128) byte |= (1 << (7 - bit));
                }
            }
            rowHex += byte.toString(16).padStart(2, '0').toUpperCase();
        }
        hexResult += /^0+$/.test(rowHex) ? "," : rowHex;
    }
    const totalBytes = finalBPR * finalCanvas.height;
    return `^GFA,${totalBytes},${totalBytes},${finalBPR},${hexResult}`;
}

async function procesarImagenALocal(img, escalaForzada = 1, rotacionForzada = 0) {
    // ── 1. Escalar al ancho máximo de la etiqueta (812 dots a 8dpmm) ────────
    // Si viene escalaForzada (del debounce), se aplica además del fit inicial.
    const MAX_W = 812;
    const MAX_H = 1218;
    const fitScale = Math.min(MAX_W / img.width, MAX_H / img.height, 1);
    const totalScale = fitScale * escalaForzada;

    // Dimensiones base sin rotación
    let dotW = Math.round(img.width  * totalScale);
    let dotH = Math.round(img.height * totalScale);

    // Si hay rotación 90/270 las dimensiones del canvas final se invierten
    let canvasW = dotW, canvasH = dotH;
    if (rotacionForzada === 90 || rotacionForzada === 270) {
        canvasW = dotH; canvasH = dotW;
    }
    canvasW = Math.min(canvasW, MAX_W);
    canvasH = Math.min(canvasH, MAX_H);

    // ── 2. Canvas intermedio sin rotación (para sharpening + binarización) ──
    const canvas = document.createElement('canvas');
    canvas.width  = dotW;
    canvas.height = dotH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, dotW, dotH);
    ctx.drawImage(img, 0, 0, dotW, dotH);

    // ── 3. Sharpening: kernel unsharp-mask 5-1-1-1-1 ────────────────────────
    const imageData = ctx.getImageData(0, 0, dotW, dotH);
    const src = new Uint8ClampedArray(imageData.data);
    const dst = imageData.data;
    for (let y = 1; y < dotH - 1; y++) {
        for (let x = 1; x < dotW - 1; x++) {
            const idx = (y * dotW + x) * 4;
            for (let c = 0; c < 3; c++) {
                const v = 5 * src[idx + c]
                    - src[((y-1)*dotW +  x   ) * 4 + c]
                    - src[((y+1)*dotW +  x   ) * 4 + c]
                    - src[( y   *dotW + x - 1) * 4 + c]
                    - src[( y   *dotW + x + 1) * 4 + c];
                dst[idx + c] = Math.max(0, Math.min(255, v));
            }
        }
    }
    ctx.putImageData(imageData, 0, 0);

    // ── 4. Aplicar rotación en canvas final ───────────────────────────────
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width  = canvasW;
    finalCanvas.height = canvasH;
    const fCtx = finalCanvas.getContext('2d');
    fCtx.fillStyle = 'white';
    fCtx.fillRect(0, 0, canvasW, canvasH);
    if (rotacionForzada !== 0) {
        fCtx.save();
        fCtx.translate(canvasW / 2, canvasH / 2);
        fCtx.rotate((rotacionForzada * Math.PI) / 180);
        fCtx.imageSmoothingEnabled = true;
        fCtx.imageSmoothingQuality = 'high';
        fCtx.drawImage(canvas, -dotW / 2, -dotH / 2, dotW, dotH);
        fCtx.restore();
    } else {
        fCtx.drawImage(canvas, 0, 0);
    }

    // ── 5. Binarización adaptativa por bloques ───────────────────────────────
    const pixels = fCtx.getImageData(0, 0, canvasW, canvasH).data;
    const BLOCK = 20;
    const luma = (i) => pixels[i] * 0.299 + pixels[i+1] * 0.587 + pixels[i+2] * 0.114;
    // Umbral desde el slider (50–100). Valor más bajo = más oscuro/agresivo.
    const umbralSlider = document.getElementById('umbralBinarizacion');
    const umbralActual = umbralSlider ? parseInt(umbralSlider.value) : 70;

    const bytesPerRow = Math.ceil(canvasW / 8);
    let hexData = "";

    for (let y = 0; y < canvasH; y++) {
        const by0 = Math.max(0, y - BLOCK);
        const by1 = Math.min(canvasH - 1, y + BLOCK);
        let rowHex = "";

        for (let bx = 0; bx < bytesPerRow; bx++) {
            let byte = 0;
            for (let bit = 0; bit < 8; bit++) {
                const px = bx * 8 + bit;
                if (px >= canvasW) break;

                const bx0 = Math.max(0, px - BLOCK);
                const bx1 = Math.min(canvasW - 1, px + BLOCK);
                let sum = 0, count = 0;
                for (let sy = by0; sy <= by1; sy += 4) {
                    for (let sx = bx0; sx <= bx1; sx += 4) {
                        sum += luma((sy * canvasW + sx) * 4);
                        count++;
                    }
                }
                const umbral = (sum / count) * (umbralActual / 100);
                if (luma((y * canvasW + px) * 4) < umbral) byte |= (1 << (7 - bit));
            }
            rowHex += byte.toString(16).padStart(2, '0').toUpperCase();
        }
        hexData += /^0+$/.test(rowHex) ? "," : rowHex;
    }

    const totalBytes = bytesPerRow * canvasH;
    return {
        gfa:  `^GFA,${totalBytes},${totalBytes},${bytesPerRow},${hexData}`,
        // dotW/dotH son las dimensiones SIN rotación (para centrado de posición)
        dotW: Math.round(img.width  * fitScale),
        dotH: Math.round(img.height * fitScale)
    };
}

/* ==========================================================================
   PREVIEW CANVAS PROPORCIONAL 4"×6" (812×1218 dots)
   ========================================================================== */

// Dimensiones lógicas de la etiqueta ZT411 a 8dpmm
const ETIQ_W = 812;
const ETIQ_H = 1218;

function actualizarPreviewImagen() {
    if (!imagenActual) return;

    const escala    = parseInt(document.getElementById('escalaImagen').value);
    const posX      = parseInt(document.getElementById('posicionX').value);
    const posY      = parseInt(document.getElementById('posicionY').value);
    const rotacion  = parseInt(document.getElementById('rotacionImagen').value);

    // ── Actualizar labels de los sliders ───────────────────────────────────
    document.getElementById('escalaDisplay').innerText    = `${escala}%`;
    document.getElementById('posicionXDisplay').innerText = posX === 406 ? 'Centro' : `${posX}px`;
    document.getElementById('posicionYDisplay').innerText = posY === 609 ? 'Centro' : `${posY}px`;

    // ── Mostrar el contenedor ──────────────────────────────────────────────
    document.getElementById('previewImagenContainer').style.display = 'block';

    // ── Dibujar en el canvas proporcional ──────────────────────────────────
    dibujarPreviewCanvas(escala / 100, posX, posY, rotacion);

    // ── Debounce: regenerar GFA solo 400ms después de soltar el slider ─────
    debounceGFA(() => regenerarGFAEscalado(escala / 100, rotacion), 400);

    validar();
}

function dibujarPreviewCanvas(escala, posX, posY, rotacion) {
    const canvas = document.getElementById('previewCanvas');
    if (!canvas) return;

    // El canvas interno siempre trabaja en dots (812×1218)
    canvas.width  = ETIQ_W;
    canvas.height = ETIQ_H;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ETIQ_W, ETIQ_H);

    // Grilla tenue de referencia (cada 100 dots ≈ 12.5mm)
    ctx.strokeStyle = '#e8eaed';
    ctx.lineWidth = 1;
    for (let x = 0; x <= ETIQ_W; x += 100) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ETIQ_H); ctx.stroke(); }
    for (let y = 0; y <= ETIQ_H; y += 100) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ETIQ_W, y); ctx.stroke(); }

    // Cargar la imagen original y dibujarla transformada
    const imgEl = new Image();
    imgEl.onload = () => {
        // Dimensiones en dots de la imagen tras escalar
        let iW = Math.round(imagenActual.dotW * escala);
        let iH = Math.round(imagenActual.dotH * escala);
        if (rotacion === 90 || rotacion === 270) { [iW, iH] = [iH, iW]; }

        // FO (esquina sup. izq.) centrado respecto al punto elegido
        const foX = posX - Math.round(iW / 2);
        const foY = posY - Math.round(iH / 2);

        // Actualizar info de tamaño
        const sizeKB = imagenActual.zplGraphics ? Math.round(imagenActual.zplGraphics.length / 1024) : 0;
        const info = document.getElementById('previewSizeInfo');
        if (info) info.innerText = `${iW}×${iH} dots · ZPL ~${sizeKB}KB`;

        // Dibujar: trasladar al centro del área que ocupará la imagen rotada,
        // luego rotar, luego dibujar con las dimensiones ORIGINALES (sin rotar).
        // ctx.rotate() se encarga del giro — drawImage siempre recibe ancho×alto original.
        const origW = Math.round(imagenActual.dotW * escala);
        const origH = Math.round(imagenActual.dotH * escala);

        ctx.save();
        ctx.translate(foX + iW / 2, foY + iH / 2);
        ctx.rotate((rotacion * Math.PI) / 180);
        // Leer umbral actual para aplicar filtro visual aproximado
        // El umbral bajo (50) = más oscuro → más contraste; alto (100) = más claro
        const umbralVal = parseInt(document.getElementById('umbralBinarizacion')?.value || 70);
        // Mapear umbral 50–100 a contrast 300%–80% y brightness 0.6–1.2
        const contrastPct = Math.round(300 - (umbralVal - 50) * 4.4);   // 50→300%, 100→80%
        const brightMult  = (0.6 + (umbralVal - 50) * 0.012).toFixed(2); // 50→0.60, 100→1.20
        ctx.filter = `contrast(${contrastPct}%) brightness(${brightMult})`;

        ctx.drawImage(imgEl, -origW / 2, -origH / 2, origW, origH);
        ctx.filter = 'none';
        ctx.restore();

        // Borde de recorte de etiqueta (lo que se imprime)
        ctx.strokeStyle = '#cc0000';
        ctx.lineWidth = 3;
        ctx.strokeRect(1, 1, ETIQ_W - 2, ETIQ_H - 2);

        // Marcador de la posición elegida (crosshair)
        ctx.strokeStyle = 'rgba(0,86,179,0.5)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.moveTo(posX, 0);      ctx.lineTo(posX, ETIQ_H); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, posY);       ctx.lineTo(ETIQ_W, posY); ctx.stroke();
        ctx.setLineDash([]);
    };
    imgEl.src = imagenActual.src;
}

/* Regenera el GFA a la escala+rotación actual (llamado con debounce) */
async function regenerarGFAEscalado(escala, rotacion) {
    if (!imagenActual?.zplGraphics) return;

    // Si la escala es 1 y rotación 0, el GFA base ya es correcto
    if (escala === 1 && rotacion === 0) return;

    const baseW = imagenActual.dotW;
    const baseH = imagenActual.dotH;

    // Regeneramos desde la imagen original (no del GFA procesado) para máxima calidad
    const imgEl = new Image();
    imgEl.onload = async () => {
        const result = await procesarImagenALocal(imgEl, escala, rotacion);
        if (imagenActual) {
            imagenActual.zplGraphicsCurrent = result.gfa;
            imagenActual.currentEscala      = escala;
            imagenActual.currentRotacion    = rotacion;
            // Actualizar info KB
            const info = document.getElementById('previewSizeInfo');
            if (info) {
                let iW = Math.round(baseW * escala);
                let iH = Math.round(baseH * escala);
                if (rotacion === 90 || rotacion === 270) [iW, iH] = [iH, iW];
                info.innerText = `${Math.min(iW, ETIQ_W)}×${Math.min(iH, ETIQ_H)} dots · ZPL ~${Math.round(result.gfa.length / 1024)}KB`;
            }
        }
    };
    imgEl.src = imagenActual.src;
}

/* Dibuja un preview simulado 100% local (sin red) de la etiqueta en modo GFA:
   fondo, encabezado (aproximado) y el bitmap del texto principal con su
   formato real. No depende de Labelary, así que siempre funciona, incluso
   con contenido grande que no entraría en una URL de preview clásica. */
function dibujarPreviewInlineGFA(editorTexto, size, orient, modoInvertido) {
    const canvas = document.getElementById('previewInlineCanvas');
    canvas.width = ETIQ_W;
    canvas.height = ETIQ_H;
    const ctx = canvas.getContext('2d');

    // Fondo de la etiqueta
    ctx.fillStyle = modoInvertido ? '#000' : '#fff';
    ctx.fillRect(0, 0, ETIQ_W, ETIQ_H);

    const colorTexto = modoInvertido ? '#fff' : '#000';

    // Encabezado (aproximación visual del mismo texto que arma generarZPL)
    if (document.getElementById('chkEncabezado').checked) {
        const val = document.getElementById('selectProducto').value;
        if (val) {
            const [cod, desc] = val.split('|');
            const f = document.getElementById('fechaEtiqueta').value.split('-').reverse().join('/');
            const txt = `${cod} ${desc} ${f}`;
            ctx.fillStyle = colorTexto;
            ctx.font = '28px Arial, Helvetica, sans-serif';
            ctx.textBaseline = 'top';
            ctx.textAlign = 'left';
            if (orient === 'V') {
                ctx.fillText(txt, 20, 20);
            } else {
                ctx.save();
                ctx.translate(778, 20);
                ctx.rotate(Math.PI / 2);
                ctx.fillText(txt, 0, 0);
                ctx.restore();
            }
        }
    }

    // Texto principal (bitmap con negrita/cursiva/subrayado/fuente/alineación)
    if (editorTexto.innerText.trim()) {
        const { bitmap, fx, fy } = calcularBitmapYPosicionTexto(editorTexto, size, orient);
        if (modoInvertido) {
            // Invierte blanco/negro del bitmap para simular el efecto de reversión (^FR)
            const tmp = document.createElement('canvas');
            tmp.width = bitmap.width;
            tmp.height = bitmap.height;
            const tctx = tmp.getContext('2d');
            tctx.drawImage(bitmap, 0, 0);
            const datos = tctx.getImageData(0, 0, tmp.width, tmp.height);
            for (let i = 0; i < datos.data.length; i += 4) {
                datos.data[i] = 255 - datos.data[i];
                datos.data[i + 1] = 255 - datos.data[i + 1];
                datos.data[i + 2] = 255 - datos.data[i + 2];
            }
            tctx.putImageData(datos, 0, 0);
            ctx.drawImage(tmp, fx, fy);
        } else {
            ctx.drawImage(bitmap, fx, fy);
        }
    }

    // Borde de recorte de la etiqueta
    ctx.strokeStyle = '#cc0000';
    ctx.lineWidth = 3;
    ctx.strokeRect(1, 1, ETIQ_W - 2, ETIQ_H - 2);
}

/* ==========================================================================
   ENVÍO A IMPRESIÓN Y PREVIEW
   ========================================================================== */
function mostrarPreview() {
    const zpl = generarZPL();
    
    // Para modo etiqueta libre, mostrar vista previa inline
    if (modoActual === 'tabEtiquetaLibre') {
        return mostrarPreviewInline(zpl);
    }
    
    // Para otros modos, mantener el modal
    const img = document.getElementById('labelaryImage');
    const spinner = document.getElementById('previewSpinner');
    const placeholder = document.getElementById('previewPlaceholder');

    img.classList.add('hidden');
    spinner.classList.add('hidden');
    placeholder.classList.add('hidden');

    if (!zpl || !zpl.trim()) {
        placeholder.innerText = 'No hay contenido para previsualizar. Complete los campos antes de abrir la vista previa.';
        placeholder.classList.remove('hidden');
        document.getElementById('modalPreview').classList.remove('hidden');
        return;
    }

    // Si estamos en modo imagen
    if (modoActual === 'tabModoImagen') {
        if (imagenActual?.procesando) {
            placeholder.innerText = '⏳ Procesando imagen con Labelary API...';
            placeholder.classList.remove('hidden');
        } else if (!imagenActual?.zplGraphics) {
            placeholder.innerText = '⚠️ Imagen no convertida. Intenta cargar nuevamente.';
            placeholder.classList.remove('hidden');
        } else {
            placeholder.innerText = '✓ Imagen convertida por Labelary API. Lista para imprimir.';
            placeholder.style.color = 'var(--primary-color)';
            placeholder.classList.remove('hidden');
        }
        document.getElementById('modalPreview').classList.remove('hidden');
        return;
    }

    spinner.classList.remove('hidden');
    img.onload = () => {
        spinner.classList.add('hidden');
        placeholder.classList.add('hidden');
        img.classList.remove('hidden');
    };
    img.onerror = () => {
        spinner.classList.add('hidden');
        img.classList.add('hidden');
        placeholder.innerText = 'No se pudo cargar la vista previa. Revise el contenido de la etiqueta e intente nuevamente.';
        placeholder.classList.remove('hidden');
    };

    const url = `http://api.labelary.com/v1/printers/8dpmm/labels/4x6/0/${encodeURIComponent(zpl)}`;
    img.src = url;
    document.getElementById('modalPreview').classList.remove('hidden');
}

function cerrarPreview() {
    const img = document.getElementById('labelaryImage');
    const spinner = document.getElementById('previewSpinner');
    const placeholder = document.getElementById('previewPlaceholder');

    img.onload = null;
    img.onerror = null;
    spinner.classList.add('hidden');
    placeholder.classList.add('hidden');
    img.classList.remove('hidden');

    document.getElementById('modalPreview').classList.add('hidden');
    img.src = "";
}

function mostrarPreviewInline(zpl) {
    const container = document.getElementById('previewInlineContainer');
    const img = document.getElementById('labelaryImageInline');
    const canvas = document.getElementById('previewInlineCanvas');
    const spinner = document.getElementById('previewInlineSpinner');
    const placeholder = document.getElementById('previewInlinePlaceholder');

    const editorTexto = document.getElementById('textoEtiqueta');
    const textoEtiqueta = editorTexto.innerText.trim();

    // Inicializar: ocultar todo excepto placeholder
    img.classList.add('hidden');
    canvas.classList.add('hidden');
    spinner.classList.add('hidden');
    placeholder.classList.add('hidden');

    if (!textoEtiqueta) {
        placeholder.innerText = 'Escribe contenido en el editor para ver la vista previa aquí...';
        placeholder.style.color = 'var(--disabled-text)';
        placeholder.classList.remove('hidden');
        container.style.display = 'block';
        return;
    }

    container.style.display = 'block';
    const usarGFA = document.getElementById('chkModoGFA').checked;

    if (usarGFA) {
        // Modo GFA: preview simulado 100% local. El ZPL con la imagen embebida
        // suele ser demasiado largo para pasarlo por URL a Labelary (falla el
        // preview clásico), así que dibujamos el mismo bitmap que se va a
        // imprimir directamente en un canvas, igual que en modo Imagen.
        try {
            const size = parseInt(document.getElementById('tamano').value);
            const orient = document.getElementById('orientacion').value;
            const modoInvertido = document.getElementById('chkInversion').checked;
            dibujarPreviewInlineGFA(editorTexto, size, orient, modoInvertido);
            canvas.classList.remove('hidden');
        } catch (e) {
            placeholder.innerText = '⚠️ Error al generar la vista previa. Revisa el contenido.';
            placeholder.style.color = 'var(--error-color)';
            placeholder.classList.remove('hidden');
        }
        return;
    }

    // Modo ZPL nativo: texto plano, el payload es chico y el preview clásico
    // vía Labelary funciona bien.
    spinner.classList.remove('hidden');

    img.onload = () => {
        spinner.classList.add('hidden');
        placeholder.classList.add('hidden');
        img.classList.remove('hidden');
    };
    
    img.onerror = () => {
        spinner.classList.add('hidden');
        img.classList.add('hidden');
        placeholder.innerText = '⚠️ Error al generar preview. Revisa el contenido.';
        placeholder.style.color = 'var(--error-color)';
        placeholder.classList.remove('hidden');
    };

    const url = `http://api.labelary.com/v1/printers/8dpmm/labels/4x6/0/${encodeURIComponent(zpl)}`;
    img.src = url;
}

function ocultarPreviewInline() {
    const container = document.getElementById('previewInlineContainer');
    const img = document.getElementById('labelaryImageInline');
    const canvas = document.getElementById('previewInlineCanvas');

    img.onload = null;
    img.onerror = null;
    img.src = "";
    canvas.classList.add('hidden');
    container.style.display = 'none';
}

/* ==========================================================================
    CONTROL DE IMPRESORA VIRTUAL
    ========================================================================== */

function togglePausePlay() {
    const btn = document.getElementById('btnPausePlay');
    const printerIp = document.getElementById('printerIp').value;
    
    if (!printerIp) {
        alert('Por favor selecciona una impresora primero');
        return;
    }
    
    if (printerState.isPaused) {
        // Reanudar: enviar comando ~PS
        sendPrinterCommand(printerIp, '~PS');
        printerState.isPaused = false;
        btn.classList.remove('playing');
        btn.innerHTML = '<span class="btn-icon">⏸️</span><span class="btn-label">Pause</span>';
    } else {
        // Pausar: enviar comando ~PP
        sendPrinterCommand(printerIp, '~PP');
        printerState.isPaused = true;
        btn.classList.add('playing');
        btn.innerHTML = '<span class="btn-icon">▶️</span><span class="btn-label">Play</span>';
    }
}

function sendFeed() {
    const printerIp = document.getElementById('printerIp').value;
    
    if (!printerIp) {
        alert('Por favor selecciona una impresora primero');
        return;
    }
    
    // Enviar ZPL para avanzar una etiqueta
    sendPrinterCommand(printerIp, '^XA^PH^XZ');
}

function startCancelPress() {
    const btn = document.getElementById('btnCancel');
    const printerIp = document.getElementById('printerIp').value;
    
    if (!printerIp) {
        alert('Por favor selecciona una impresora primero');
        return;
    }
    
    btn.classList.add('holding');
    
    // Configurar timeout para 1.5 segundos
    printerState.cancelPressTimeout = setTimeout(() => {
        // Mantener presionado 1.5s: Limpiar cola completa (~JA)
        sendPrinterCommand(printerIp, '~JA');
        btn.innerHTML = '<span class="btn-icon">✓</span><span class="btn-label">Limpiado</span>';
        setTimeout(() => {
            btn.innerHTML = '<span class="btn-icon">⏹️</span><span class="btn-label">Cancel</span>';
        }, 1000);
    }, 1500);
}

function endCancelPress() {
    const btn = document.getElementById('btnCancel');
    const printerIp = document.getElementById('printerIp').value;
    
    btn.classList.remove('holding');
    
    // Si no se llegó a 1.5s, fue un click simple
    if (printerState.cancelPressTimeout) {
        clearTimeout(printerState.cancelPressTimeout);
        printerState.cancelPressTimeout = null;
        
        // Click simple: Cancelar solo el trabajo actual (~CA)
        if (printerIp) {
            sendPrinterCommand(printerIp, '~CA');
            btn.innerHTML = '<span class="btn-icon">✓</span><span class="btn-label">Cancelado</span>';
            setTimeout(() => {
                btn.innerHTML = '<span class="btn-icon">⏹️</span><span class="btn-label">Cancel</span>';
            }, 1000);
        }
    }
}

function sendPrinterCommand(printerIp, command) {
    // Construir el comando de control (sin wrapper ^XA...^XZ)
    let commandStr = command;
    
    // Enviar a la impresora usando el mismo endpoint que las etiquetas
    fetch(`http://${printerIp}/pstprnt`, {
        method: 'POST',
        mode: 'no-cors',
        body: commandStr
    })
    .then(response => {
        console.log(`Comando ${command} enviado correctamente`);
    })
    .catch(error => console.error('Error de conexión:', error));
}

/* ==========================================================================
   MODAL EDITOR ZPL
   ========================================================================== */
let zplEditando = false;

function mostrarEditorZPL() {
    const copias = document.getElementById('copias').value;
    const zpl = generarZPL();

    if (!zpl || zpl.trim() === '') {
        alert('No hay contenido para generar ZPL. Complete los campos primero.');
        return;
    }

    const zplFinal = zpl.replace('^XZ', `^PQ${copias}^XZ`);
    const editor = document.getElementById('zplEditor');
    editor.value = zplFinal;
    editor.readOnly = true;
    zplEditando = false;

    const sizeKB = Math.round(zplFinal.length / 1024);
    const info = document.getElementById('zplSizeInfo');
    info.innerText = `${zplFinal.length.toLocaleString()} chars · ${sizeKB}KB`;
    info.style.color = zplFinal.length > 1080000 ? 'var(--error-color)' : 'var(--disabled-text)';

    const btnEdit = document.getElementById('btnToggleEdit');
    btnEdit.textContent = '✏️ Editar';
    btnEdit.classList.remove('active');

    document.getElementById('modalZPL').classList.remove('hidden');
}

function cerrarModalZPL() {
    zplEditando = false;
    document.getElementById('zplEditor').readOnly = true;
    document.getElementById('modalZPL').classList.add('hidden');
}

function toggleEditZPL() {
    zplEditando = !zplEditando;
    const editor = document.getElementById('zplEditor');
    const btn = document.getElementById('btnToggleEdit');

    editor.readOnly = !zplEditando;
    if (zplEditando) {
        btn.textContent = '🔒 Bloquear';
        btn.classList.add('active');
        editor.focus();
        editor.setSelectionRange(0, 0);
        editor.scrollTop = 0;
    } else {
        btn.textContent = '✏️ Editar';
        btn.classList.remove('active');
    }

    // Recalcular tamaño con el contenido actual
    const cur = editor.value;
    const info = document.getElementById('zplSizeInfo');
    info.innerText = `${cur.length.toLocaleString()} chars · ${Math.round(cur.length / 1024)}KB`;
    info.style.color = cur.length > 1080000 ? 'var(--error-color)' : 'var(--disabled-text)';
}

async function enviarZPLDesdeEditor() {
    const ip = document.getElementById('printerIp').value;
    if (!ip) { alert('Seleccione una impresora primero.'); return; }

    const zplFinal = document.getElementById('zplEditor').value.trim();
    if (!zplFinal) { alert('El editor está vacío.'); return; }

    if (zplFinal.length > 1080000) {
        alert(`ZPL demasiado grande (${Math.round(zplFinal.length / 1024)}KB). Límite: 1080KB.`);
        return;
    }

    const btn = document.getElementById('btnEnviarZPL');
    btn.disabled = true;
    btn.textContent = 'Enviando...';

    try {
        await fetch(`http://${ip}/pstprnt`, { method: 'POST', mode: 'no-cors', body: zplFinal });
        btn.textContent = '✅ ¡Enviado!';
        btn.style.background = '#28a745';
    } catch (e) {
        btn.textContent = '❌ Error conexión';
        btn.style.background = 'var(--error-color)';
    }
    setTimeout(() => {
        btn.textContent = '🖨️ ENVIAR ZPL';
        btn.style.background = '';
        btn.disabled = false;
    }, 2500);
}

async function imprimir() {
    const ip = document.getElementById('printerIp').value;
    const copias = document.getElementById('copias').value;
    const status = document.getElementById('status');

    if (!ip) return alert("Seleccione impresora");

    if (modoActual === 'tabModoIC') {
        const confirmar = confirm('IMPORTANTE: Estas etiquetas NO reemplazan la declaracion de productos por JDE. ¿Desea continuar con la impresion?');
        if (!confirmar) return;
    }

    if (modoActual === 'tabModoG8') {
        const item = document.getElementById('g8Item').value.trim();
        const cant = document.getElementById('g8Cantidad').value.trim();
        const ubic = document.getElementById('g8Ubicacion').value.trim();
        if (!item || !cant || !ubic) return alert("Completá Código de Item, Cantidad y Ubicación para imprimir.");
    }

    if (modoActual === 'tabModoImagen') {
        if (!imagenActual) return alert("Cargue una imagen antes de imprimir");
    }

    let textoHist = modoActual === 'tabEtiquetaLibre' ? 
        document.getElementById('textoEtiqueta').innerText : 
        (modoActual === 'tabModoImagen' ? `IMAGEN: ${document.getElementById('imagenFile').value.split('\\').pop()}` :
        (modoActual === 'tabModoG8' ? `G8: ${document.getElementById('g8Item').value} | ${document.getElementById('g8Ubicacion').value}` :
        `IC: ${document.getElementById('icItem').value}`));

    // Guardamos también el HTML con formato (negrita/cursiva/subrayado/fuente/alineación)
    // para poder restaurarlo tal cual desde el historial.
    const htmlHist = modoActual === 'tabEtiquetaLibre' ? document.getElementById('textoEtiqueta').innerHTML : null;

    const tipoHist = modoActual === 'tabEtiquetaLibre' ? 'ETIQUETA' : (modoActual === 'tabModoImagen' ? 'IMAGEN' : (modoActual === 'tabModoG8' ? 'G8' : 'IC'));
    const datosIC = modoActual === 'tabModoIC'
        ? {
            item: document.getElementById('icItem').value,
            lote: document.getElementById('icLote').value,
            cantidad: document.getElementById('icCantidad').value,
            wo: document.getElementById('icWO').value,
            vto: document.getElementById('icVto').value
        }
        : null;

    guardarEnHistorial({ ip, texto: textoHist, html: htmlHist, tipo: tipoHist, datosIC });

    let zplFinal = generarZPL().replace('^XZ', `^PQ${copias}^XZ`);
    
    // Validar tamaño del ZPL para prevenir saturación de buffer
    if (zplFinal.length > 1080000) { //antes 80000
        status.style.display = "block";
        status.innerText = "❌ ZPL demasiado grande (" + Math.floor(zplFinal.length / 1024) + "KB). Usa imagen más pequeña.";
        status.style.color = "red";
        setTimeout(() => status.style.display = "none", 5000);
        return;
    }
    
    status.style.display = "block";
    status.innerText = "Enviando...";

    try {
        await fetch(`http://${ip}/pstprnt`, { method: 'POST', mode: 'no-cors', body: zplFinal });
        const sizeKB = Math.floor(zplFinal.length / 1024);
        status.innerText = "¡Enviado! (" + sizeKB + "KB)";
        status.style.color = "green";
    } catch (e) {
        status.innerText = "Error conexión";
        status.style.color = "red";
    }
    setTimeout(() => status.style.display = "none", 3000);
}

/* ==========================================================================
   GESTIÓN DE HISTORIAL
   ========================================================================== */
function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('active');
    renderizarHistorial();
}

function activarTabProgramaticamente(nombreTab) {
    cambiarTab(null, nombreTab);
    const botones = document.querySelectorAll('.tab-btn');
    botones.forEach(btn => {
        const esTabActiva = btn.getAttribute('onclick')?.includes(`'${nombreTab}'`);
        btn.classList.toggle('active', !!esTabActiva);
    });
}

function guardarEnHistorial(datos) {
    if (!datos.texto) return;
    historial.unshift({
        id: Date.now(),
        fecha: new Date().toLocaleTimeString(),
        fijada: false,
        ...datos
    });
    historial = historial.slice(0, 10);
    localStorage.setItem('historial', JSON.stringify(historial));
}

function persistirHistorial() {
    localStorage.setItem('historial', JSON.stringify(historial));
}

function eliminarCardHistorial(id) {
    historial = historial.filter(item => item.id !== id);
    persistirHistorial();
    renderizarHistorial();
}

function fijarCardHistorial(id) {
    historial = historial.map(item => item.id === id ? { ...item, fijada: !item.fijada } : item);
    historial.sort((a, b) => {
        const aFijada = !!a.fijada;
        const bFijada = !!b.fijada;
        if (aFijada !== bFijada) return aFijada ? -1 : 1;
        return b.id - a.id;
    });
    persistirHistorial();
    renderizarHistorial();
}

function renderizarHistorial() {
    const lista = document.getElementById('historial-lista');
    lista.innerHTML = '';
    const historialOrdenado = [...historial].sort((a, b) => {
        const aFijada = !!a.fijada;
        const bFijada = !!b.fijada;
        if (aFijada !== bFijada) return aFijada ? -1 : 1;
        return b.id - a.id;
    });

    historialOrdenado.forEach(item => {
        const tipo = item.tipo || (item.texto?.startsWith('IC: ') ? 'IC' : 'ETIQUETA');
        const card = document.createElement('div');
        card.className = 'mini-card';
        if (item.fijada) card.classList.add('mini-card-fijada');
        card.innerHTML = `
            <div class="mini-card-top">
                <h4>${item.fecha} | ${tipo}</h4>
                <div class="mini-card-actions">
                    <button class="mini-card-btn" title="Fijar" aria-label="Fijar">${item.fijada ? '📌' : '📍'}</button>
                    <button class="mini-card-btn" title="Borrar" aria-label="Borrar">✖️</button>
                </div>
            </div>
            <p>${item.texto.substring(0, 30)}...</p>`;

        const btnFijar = card.querySelector('.mini-card-actions .mini-card-btn:nth-child(1)');
        const btnBorrar = card.querySelector('.mini-card-actions .mini-card-btn:nth-child(2)');

        btnFijar.addEventListener('click', (event) => {
            event.stopPropagation();
            fijarCardHistorial(item.id);
        });

        btnBorrar.addEventListener('click', (event) => {
            event.stopPropagation();
            eliminarCardHistorial(item.id);
        });

        card.addEventListener('click', () => cargarDesdeHistorial(item));
        lista.appendChild(card);
    });
}

function cargarDesdeHistorial(item) {
    if (!item || !item.texto) return;

    if (item.tipo === 'IC' || item.texto.startsWith('IC: ')) {
        activarTabProgramaticamente('tabModoIC');
        const inputItem = document.getElementById('icItem');
        const inputLote = document.getElementById('icLote');
        const inputCantidad = document.getElementById('icCantidad');
        const inputWO = document.getElementById('icWO');
        const inputVto = document.getElementById('icVto');

        const codigo = item.datosIC?.item || item.texto.replace('IC: ', '').trim();
        inputItem.value = codigo;
        inputLote.value = item.datosIC?.lote || '';
        inputCantidad.value = item.datosIC?.cantidad || '';
        inputWO.value = item.datosIC?.wo || '';
        inputVto.value = item.datosIC?.vto || '';
        autoCompletarDescripcion();
        return;
    }

    activarTabProgramaticamente('tabEtiquetaLibre');
    const editor = document.getElementById('textoEtiqueta');
    if (item.html) {
        editor.innerHTML = item.html;
    } else {
        editor.innerText = item.texto;
    }
    validar();
}

function limpiarHistorial() {
    historial = historial.filter(item => !!item.fijada);
    if (historial.length === 0) {
        localStorage.removeItem('historial');
    } else {
        persistirHistorial();
    }
    renderizarHistorial();
}
async function importarDesdePortapapelesG8() {
    const ip = document.getElementById('printerIp').value;
    if (!ip) return alert("❌ Por favor, selecciona una impresora primero.");

    try {
        const text = await navigator.clipboard.readText();
        const data = JSON.parse(text);

        if (!Array.isArray(data)) {
            alert("❌ El contenido del portapapeles no es un JSON válido.");
            return;
        }
         // --- ESTA ES LA LÍNEA QUE INVIERTE EL ORDEN ---
        data.reverse(); 
       
        if (!confirm(`Se enviarán ${data.length} etiquetas a la impresora. ¿Continuar?`)) return;

        const sucursal = document.getElementById('g8Sucursal')?.value || '03487000';
        const copias = document.getElementById('copias')?.value || 1;

        for (const registro of data) {
            const { codigo, ubicacion } = registro;

            // Parsing del código de 25 dígitos
            const codCorto = codigo.substring(1, 8);
            const lote = codigo.substring(8, 20);
            
            // Convertimos a número y formateamos a 6 decimales
            const cantidadNum = parseInt(codigo.substring(22, 25));
            const cantidadFormateada = cantidadNum.toFixed(6);

            // Extensión del código: añadir 9010 adelante
            const itemExtendido = "9010" + codCorto;

            // Formato ZPL exacto (Multilínea y Legible)
            const zpl = `^XA
                ^CI28
                ^PW812
                ^LL1218
                ^FO0,0^GB812,1218,812,B^FS
                ^FO550,10^A0B,300,280^FR^FD${ubicacion.toUpperCase()}^FS
                ^FO350,860^A0B,90,80^FR^FD${sucursal}^FS
                ^FO350,550^A0B,90,50^FR^FD${cantidadFormateada}^FS
                ^FO150,50^A0B,90,50^FR^FDL: ${lote}^FS
                ^FO100,560^A0B,180,120^FR^FD${itemExtendido}^FS
                ^PQ${copias}^PQ${copias}
                ^XZ`;

            // Envío a la Zebra
            await fetch(`http://${ip}/pstprnt`, {
                method: 'POST',
                mode: 'no-cors',
                body: zpl
            });
        }

        alert(`✅ Proceso finalizado: ${data.length} etiquetas enviadas.`);
    } catch (err) {
        console.error("Error:", err);
        alert("❌ Error: Asegurate de copiar el JSON correctamente antes de presionar el botón.");
    }
}
