const byId = id => document.getElementById(id);
const states = ['Recibido', 'En atención', 'Atendido'];
const colors = ['received', 'working', 'done'];
const priorities = ['Normal', 'Alta', 'Urgente'];
const zones = ['Santa Clara', 'Vitarte', 'Huaycán', 'Salamanca', 'Mayorazgo', 'Otra zona de Ate'];
const storageKey = 'reportaya-reports-v1';
const now = Date.now();
const samples = [
  ['Santa Clara', 'Parque de Santa Clara', 'Bolsas acumuladas junto a la vereda.', -12.0191, -76.8968, 0, 3],
  ['Vitarte', 'Av. Nicolás Ayllón', 'Escombros cerca del cruce peatonal.', -12.0267, -76.9221, 1, 5],
  ['Huaycán', 'Ingreso a Huaycán', 'Residuos comerciales cerca del paradero.', -12.0139, -76.8361, 2, 2],
  ['Santa Clara', 'Av. La Estrella', 'Bolsas frente a un terreno vacío.', -12.0272, -76.8831, 0, 1]
].map(([zone, address, description, lat, lng, state, votes], index) => ({
  id: 'RY-DEMO-' + (index + 1), zone, address, description, lat, lng, state, votes,
  type: ['Residuos domésticos', 'Escombros', 'Residuos comerciales', 'Residuos domésticos'][index],
  priority: index === 1 ? 'Alta' : 'Normal', crew: state ? 'Cuadrilla 1' : '',
  sample: true, history: Array.from({length: state + 1}, (_, step) => ({
    state: step, date: now - (4 - index - step / 2) * 86400000
  }))
}));
let reports = samples;
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (Array.isArray(saved)) reports = saved;
} catch {}
let managing = false;
let picking = false;
let zoom = 12;
let center = {lat: -12.027, lng: -76.890};
const districtCenter = {...center};
const dialog = byId('dialog');
const form = byId('report-form');
const detail = byId('detail');
const map = document.querySelector('.map');

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function fillSelect(select, values, all) {
  select.replaceChildren();
  if (all) select.add(new Option(all, ''));
  values.forEach(value => select.add(new Option(value, value)));
}

fillSelect(byId('state-filter'), states, 'Todos');
fillSelect(byId('zone-filter'), zones, 'Todas');
fillSelect(byId('priority-filter'), priorities, 'Todas');
fillSelect(form.elements.zone, zones, 'Selecciona');

function save(next, message) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    byId('notice').textContent = 'El navegador no pudo guardar el cambio. Verifica el espacio disponible.';
    return false;
  }
  reports = next;
  byId('notice').textContent = message;
  render();
  return true;
}

function filteredReports() {
  const state = byId('state-filter').value;
  const zone = byId('zone-filter').value;
  const priority = byId('priority-filter').value;
  return reports.filter(report => (!state || states[report.state] === state)
    && (!zone || report.zone === zone) && (!managing || !priority || report.priority === priority));
}

function project(lat, lng) {
  const size = 256 * 2 ** zoom;
  const rad = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
  return {x: (lng + 180) / 360 * size, y: (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * size};
}

function mapOrigin() {
  const point = project(center.lat, center.lng);
  return {x: point.x - map.clientWidth / 2, y: point.y - map.clientHeight / 2};
}

let drawnMap = '';
function drawMap(items = filteredReports()) {
  if (!map.clientWidth) return;
  const origin = mapOrigin();
  const tiles = byId('map-tiles');
  const signature = [zoom, origin.x, origin.y, map.clientWidth, map.clientHeight].join(',');
  if (signature !== drawnMap) {
    drawnMap = signature;
    tiles.replaceChildren();
    const tileCount = 2 ** zoom;
    for (let row = Math.floor(origin.y / 256); row <= Math.floor((origin.y + map.clientHeight) / 256); row++) {
      if (row < 0 || row >= tileCount) continue;
      for (let col = Math.floor(origin.x / 256); col <= Math.floor((origin.x + map.clientWidth) / 256); col++) {
        const image = element('img');
        image.alt = '';
        const x = ((col % tileCount) + tileCount) % tileCount;
        image.src = 'https://tile.openstreetmap.org/' + zoom + '/' + x + '/' + row + '.png';
        image.style.left = (col * 256 - origin.x) + 'px';
        image.style.top = (row * 256 - origin.y) + 'px';
        tiles.append(image);
      }
    }
  }
  const pins = byId('map-pins');
  pins.replaceChildren();
  items.forEach((report, index) => {
    const point = project(report.lat, report.lng);
    const x = point.x - origin.x;
    const y = point.y - origin.y;
    if (x < 16 || y < 16 || x > map.clientWidth - 16 || y > map.clientHeight - 16) return;
    const marker = element('button', String(index + 1), 'marker ' + colors[report.state]);
    marker.style.left = x + 'px';
    marker.style.top = y + 'px';
    marker.setAttribute('aria-label', report.address + ', ' + states[report.state]);
    marker.title = report.address;
    marker.onclick = () => showDetail(report);
    pins.append(marker);
  });
}

function badge(report) {
  return element('span', states[report.state], 'tag ' + colors[report.state]);
}

function render() {
  const items = filteredReports();
  const summaries = [['Reportes', reports.length], ...states.map((state, index) =>
    [state, reports.filter(report => report.state === index).length])];
  byId('stats').replaceChildren(...summaries.map(([label, value]) => {
    const card = element('div', undefined, 'stat');
    card.append(element('span', label), element('strong', value));
    return card;
  }));
  const insights = byId('insights');
  insights.hidden = !managing;
  if (managing) {
    const closed = reports.filter(report => report.state === 2);
    const hours = closed.reduce((total, report) => total + (report.history.at(-1).date - report.history[0].date) / 3600000, 0);
    const recurring = zones.map(zone => [zone, reports.filter(report => report.zone === zone).length])
      .filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1]);
    const rate = reports.length ? Math.round(closed.length / reports.length * 100) : 0;
    insights.replaceChildren(element('h2', 'Indicadores de gestión'),
      element('p', 'Atendidos: ' + rate + '% · Tiempo promedio: ' + (closed.length ? (hours / closed.length).toFixed(1) + ' h' : 'sin casos cerrados')),
      element('p', 'Zonas con varios reportes: ' + (recurring.map(([zone, count]) => zone + ' (' + count + ')').join(', ') || 'ninguna')));
  }
  const list = byId('list');
  list.replaceChildren();
  items.forEach((report, index) => {
    const row = element('article', undefined, 'row');
    const top = element('div', undefined, 'row-top');
    top.append(element('h3', (index + 1) + '. ' + report.address), badge(report));
    const open = element('button', managing ? 'Gestionar' : 'Ver seguimiento');
    open.onclick = () => showDetail(report);
    const locate = element('button', 'Ubicar');
    locate.onclick = () => {
      center = {lat: report.lat, lng: report.lng};
      drawMap();
      map.scrollIntoView({block: 'nearest'});
    };
    const actions = element('div', undefined, 'actions');
    actions.append(open, locate);
    row.append(top, element('p', report.zone + ' · ' + report.type + (report.sample ? ' · Ejemplo' : '')),
      element('p', report.description), actions);
    list.append(row);
  });
  if (!items.length) list.append(element('p', 'No hay reportes con estos filtros.', 'empty'));
  drawMap(items);
}

function openDialog(title, editing) {
  byId('dialog-title').textContent = title;
  form.hidden = !editing;
  detail.hidden = editing;
  if (!dialog.open) dialog.showModal();
}

function appendPhoto(container, source, title, caption) {
  const section = element('section', undefined, 'evidence');
  section.append(element('h3', title));
  container.append(section);
  if (!source) {
    section.append(element('p', 'Este reporte no tiene una imagen adjunta.'));
    return;
  }
  const photo = element('img', undefined, 'detail-photo');
  photo.src = source;
  photo.alt = caption || title;
  const button = element('button', undefined, 'photo-button');
  button.type = 'button';
  button.setAttribute('aria-label', 'Ampliar imagen: ' + title);
  button.append(photo, element('span', 'Ampliar imagen'));
  button.onclick = () => {
    const full = byId('full-photo');
    full.src = source;
    full.alt = photo.alt;
    byId('photo-title').textContent = title;
    byId('photo-viewer').showModal();
  };
  section.append(button);
  if (caption) section.append(element('p', caption));
}

function showDetail(report) {
  openDialog(report.address, false);
  detail.replaceChildren(badge(report), element('p', report.id + ' · ' + report.zone + (report.sample ? ' · Ejemplo' : '')),
    element('p', report.type + ' · Prioridad ' + report.priority), element('p', report.description, 'detail-description'));
  const demoPhoto = report.sample && report.id === 'RY-DEMO-1' && !report.photo;
  appendPhoto(detail, demoPhoto ? 'residuos-ejemplo.jpg' : report.photo,
    'Foto del reporte', demoPhoto ? 'Imagen ilustrativa generada para la demo.' : '');
  if (report.crew) detail.append(element('p', 'Cuadrilla asignada: ' + report.crew));
  const history = element('ol', undefined, 'timeline');
  const formatter = new Intl.DateTimeFormat('es-PE', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima'});
  report.history.forEach(event => history.append(element('li', states[event.state] + ' · ' + formatter.format(event.date))));
  detail.append(element('h3', 'Historial del reporte'), history);
  if (report.proof) appendPhoto(detail, report.proof, 'Foto de verificación');
  if (managing) {
    openManagement(report);
    return;
  }
  const vote = element('button', report.confirmed ? 'Ya confirmaste este caso' : 'Confirmar que sigue aquí');
  vote.disabled = report.confirmed || report.state === 2;
  vote.onclick = () => {
    const updated = {...report, confirmed: true, votes: report.votes + 1};
    if (save(reports.map(item => item.id === report.id ? updated : item), 'Confirmación registrada.')) showDetail(updated);
  };
  detail.append(element('p', report.votes + ' confirmaciones vecinales'), vote);
}

function labelControl(label, control) {
  const wrapper = element('label', label);
  wrapper.append(control);
  return wrapper;
}

function openManagement(report) {
  const editor = element('form');
  const state = element('select');
  fillSelect(state, states.slice(report.state, report.state + 2));
  const priority = element('select');
  fillSelect(priority, priorities);
  priority.value = report.priority;
  const crew = element('input');
  crew.value = report.crew;
  crew.maxLength = 60;
  const proof = element('input');
  proof.type = 'file';
  proof.accept = 'image/*';
  const status = element('p');
  status.setAttribute('role', 'status');
  const submit = element('button', 'Guardar cambios', 'primary');
  const proofField = labelControl('Foto de verificación (opcional)', proof);
  const toggleProof = () => { proofField.hidden = states.indexOf(state.value) !== 2; };
  state.onchange = toggleProof;
  toggleProof();
  editor.append(labelControl('Estado', state), labelControl('Prioridad', priority),
    labelControl('Cuadrilla', crew), proofField, status, submit);
  editor.onsubmit = async event => {
    event.preventDefault();
    const nextState = states.indexOf(state.value);
    if (nextState > 0 && !crew.value.trim()) {
      status.textContent = 'Asigna una cuadrilla para continuar.';
      crew.focus();
      return;
    }
    submit.disabled = true;
    try {
      const updated = {...report, state: nextState, priority: priority.value, crew: crew.value.trim()};
      if (nextState !== report.state) updated.history = [...report.history, {state: nextState, date: Date.now()}];
      if (nextState === 2 && proof.files[0]) updated.proof = await compressPhoto(proof.files[0]);
      const message = nextState === report.state ? 'Cambios guardados.' : report.id + ' pasó a «' + states[nextState] + '».';
      if (save(reports.map(item => item.id === report.id ? updated : item), message)) {
        showDetail(updated);
        detail.prepend(element('p', message));
      } else status.textContent = 'El navegador no pudo guardar el cambio.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  detail.append(editor);
}

async function compressPhoto(file) {
  if (!file || !file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) {
    throw new Error('Selecciona una imagen de hasta 12 MB.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1100 / Math.max(image.width, image.height));
    const canvas = element('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    throw new Error('No se pudo leer la imagen. Prueba con JPG, PNG o WebP.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function setCoordinates(lat, lng) {
  form.elements.lat.value = lat.toFixed(6);
  form.elements.lng.value = lng.toFixed(6);
}

byId('new').onclick = () => {
  if (picking) return;
  form.reset();
  byId('form-status').textContent = '';
  openDialog('Nuevo reporte', true);
};
byId('close').onclick = () => dialog.close();
byId('pick').onclick = () => {
  picking = true;
  center = {...districtCenter};
  zoom = 12;
  drawMap();
  dialog.close();
  map.classList.add('picking');
  byId('map-hint').textContent = 'Toca el punto del reporte en el mapa o presiona Esc para volver.';
  map.scrollIntoView({block: 'center'});
};

function finishPicking() {
  picking = false;
  map.classList.remove('picking');
  byId('map-hint').textContent = 'Selecciona un marcador para consultar el caso.';
  openDialog('Nuevo reporte', true);
}

document.addEventListener('keydown', event => {
  if (picking && event.key === 'Escape') finishPicking();
});
map.onclick = event => {
  if (!picking || event.target.closest('button, a')) return;
  const bounds = map.getBoundingClientRect();
  const origin = mapOrigin();
  const size = 256 * 2 ** zoom;
  const lng = (event.clientX - bounds.left + origin.x) / size * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (event.clientY - bounds.top + origin.y) / size))) * 180 / Math.PI;
  setCoordinates(lat, lng);
  finishPicking();
};
byId('gps').onclick = () => {
  const status = byId('form-status');
  if (!navigator.geolocation) {
    status.textContent = 'La ubicación automática no está disponible. Usa el mapa.';
    return;
  }
  const button = byId('gps');
  const requestedAt = form.dataset.draft;
  button.disabled = true;
  status.textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition(({coords}) => {
    button.disabled = false;
    if (requestedAt !== form.dataset.draft) return;
    setCoordinates(coords.latitude, coords.longitude);
    status.textContent = 'Ubicación registrada.';
  }, () => {
    button.disabled = false;
    if (requestedAt === form.dataset.draft) status.textContent = 'No se pudo obtener la ubicación. Elige un punto en el mapa.';
  }, {timeout: 8000});
};
form.addEventListener('reset', () => { form.dataset.draft = String(Date.now()); });

form.onsubmit = async event => {
  event.preventDefault();
  const values = new FormData(form);
  const address = values.get('address').trim();
  const description = values.get('description').trim();
  const status = byId('form-status');
  if (!address || !description) {
    status.textContent = 'Completa la referencia y la descripción.';
    return;
  }
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  const draft = form.dataset.draft;
  try {
    const photo = await compressPhoto(values.get('photo'));
    if (draft !== form.dataset.draft) return;
    const id = 'RY-' + crypto.randomUUID().slice(0, 8).toUpperCase();
    const report = {id, address, description, photo, zone: values.get('zone'), type: values.get('type'),
      lat: Number(values.get('lat')), lng: Number(values.get('lng')), state: 0, priority: 'Normal',
      votes: 0, crew: '', history: [{state: 0, date: Date.now()}]};
    if (save([report, ...reports], 'Reporte registrado. Código ' + id + '.')) {
      byId('state-filter').value = '';
      byId('zone-filter').value = '';
      byId('priority-filter').value = '';
      center = {lat: report.lat, lng: report.lng};
      render();
      if (dialog.open) showDetail(report);
    } else status.textContent = 'El navegador no pudo guardar el reporte.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
};

function setView(isManaging) {
  managing = isManaging;
  byId('citizen').setAttribute('aria-pressed', String(!managing));
  byId('manage').setAttribute('aria-pressed', String(managing));
  byId('priority-wrap').hidden = !managing;
  byId('list-title').textContent = managing ? 'Panel de gestión · Demo' : 'Reportes del distrito';
  render();
}

byId('citizen').onclick = () => setView(false);
byId('manage').onclick = () => setView(true);
byId('zoom-in').onclick = () => { zoom = Math.min(18, zoom + 1); drawMap(); };
byId('zoom-out').onclick = () => { zoom = Math.max(10, zoom - 1); drawMap(); };
['state-filter', 'zone-filter', 'priority-filter'].forEach(id => { byId(id).onchange = render; });
new ResizeObserver(() => drawMap()).observe(map);
window.addEventListener('storage', event => {
  if (event.key !== storageKey) return;
  reports = event.newValue ? JSON.parse(event.newValue) : samples;
  if (dialog.open && !detail.hidden) dialog.close();
  render();
});
render();
