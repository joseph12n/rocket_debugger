import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEMO = path.join(ROOT, 'demo');

const id = () => crypto.randomUUID();

function node(type, opts = {}) {
  return {
    father: type,
    command: opts.command ?? '',
    id: id(),
    group: opts.group ?? 'scripts',
    mode_live: false,
    line: opts.line,
    description: opts.description ?? '',
    stop_onerror: opts.stopOnError ?? false,
    run_onerror: false,
    stop_robot_onerror: false,
    run_onerror_robot: '',
    run_when: 'True',
    children: opts.children ?? [],
    else: opts.else ?? [],
    execute: 2,
    index: opts.index ?? 0,
    execute_debugg: 0,
    img: '',
    message: '',
    screenshot: '',
    extra: [],
    ...(opts.var ? { var: opts.var } : {}),
    ...(opts.getvar ? { getvar: opts.getvar } : {}),
    ...(opts.module ? { module: opts.module } : {}),
    ...(opts.option ? { option: opts.option } : {})
  };
}

function moduleNode(moduleName, moduleCommand, params, opts = {}) {
  const payload = { module_name: moduleName, module: moduleCommand, ...params };
  return node('module', {
    command: JSON.stringify(payload),
    module: moduleCommand,
    group: opts.group ?? 'scripts',
    description: opts.description ?? '',
    line: opts.line,
    children: opts.children ?? [],
    else: opts.else ?? []
  });
}

function varRow(name, category, type = 'string', defaultValue = '') {
  return {
    name,
    data: '',
    type,
    category,
    status: '0',
    defaultValue,
    disabled: false,
    index: 0,
    id: id()
  };
}

function robot(name, description, commands, vars, modules = []) {
  return {
    project: {
      commands,
      ifs: [],
      modules,
      profile: {
        log_destination: 'db_path',
        deactivate_log: false,
        name,
        description,
        log_path: ''
      },
      vars,
      expose: { title: { en: name, es: name, pr: name }, description: { en: description, es: description, pr: description }, form: [] }
    }
  };
}

const MODULES = [
  { name: 'SystemAdvanced', status: 'Installed', version: '2.8', last_version: '2.8' },
  { name: 'gmail_', status: 'Installed', version: '1.12.7', last_version: '1.12.7' }
];

const varsMain = [
  varRow('fecha_hoy', 'INFO LOG'),
  varRow('datos', 'DATOS EXCEL'),
  varRow('respuesta', 'VALIDACIONES'),
  varRow('ruta_excel', 'DATOS CONFIG'),
  varRow('url', 'DATOS CONFIG'),
  varRow('destinatarios', 'DATOS CONFIG'),
  varRow('api_key', 'CREDENCIALES', 'string', 'demo_placeholder_12345'),
  varRow('contador', 'INFO LOG')
];

const main = robot(
  'main',
  'Orquesta la lectura del Excel, el procesamiento de filas y la notificacion final',
  [
    node('trycatch', {
      line: '1',
      group: 'logic',
      children: [
        moduleNode('SystemAdvanced', 'cleanVarsByCategory', { categoria: 'DATOS EXCEL,VALIDACIONES' }, { line: '1.1', group: 'logic', description: 'limpiar variables de la ejecucion anterior' }),
        node('setVar', { line: '1.2', command: 'datetime.now().strftime("%Y%m%d_%H%M%S")', var: 'fecha_hoy', group: 'system', description: 'fecha y hora de inicio' }),
        node('execRocketBotDB', { line: '1.3', command: 'leer_datos', description: 'lee el Excel de entrada' }),
        node('evaluateIf', {
          line: '1.4',
          command: '{datos}',
          group: 'logic',
          description: 'si hay datos, procesar fila por fila',
          children: [
            node('for', {
              line: '1.4.1',
              command: JSON.stringify({ iterable: '{datos}', count: 0 }),
              var: 'row',
              group: 'logic',
              description: 'recorrer las filas del Excel',
              children: [node('execRocketBotDB', { line: '1.4.1.1', command: 'procesar_filas', description: 'procesa una fila' })]
            })
          ],
          else: [node('log_message', { line: '1.4.2', command: 'Sin datos para procesar', option: 'warning', group: 'system', description: 'aviso de Excel vacio' })]
        }),
        node('execRocketBotDB', { line: '1.5', command: 'notificar', description: 'envia el resumen por correo' }),
        node('execRocketBotDB', { line: '1.6', command: 'generar_reporte', description: 'genera reporte PDF (robot pendiente)' })
      ],
      else: [
        node('log_message', { line: '1.7', command: 'Error en main: {error}', option: 'error', group: 'system', description: 'registra el error' }),
        node('stop_all', { line: '1.8', description: 'detiene la ejecucion' })
      ]
    })
  ],
  varsMain,
  MODULES
);

const varsLeer = [varRow('ruta_excel', 'DATOS CONFIG'), varRow('datos', 'DATOS EXCEL'), varRow('filas', 'DATOS EXCEL')];
const leerDatos = robot(
  'leer_datos',
  'Abre el Excel, cuenta filas y extrae el rango con informacion',
  [
    node('readxlsx', { line: '1.1', command: JSON.stringify({ file_path: '{ruta_excel}' }), getvar: 'res', group: 'xlsx', description: 'abre el archivo Excel' }),
    node('getrows', { line: '1.2', command: 'filas', var: 'filas', group: 'xlsx', description: 'cuenta las filas con datos' }),
    node('getcell', { line: '1.3', command: 'A2:D{filas}', getvar: 'datos', group: 'xlsx', description: 'extrae rango A2:D{filas}' }),
    node('waitforobject', {
      line: '1.4',
      command: JSON.stringify({ object: 'tabla_datos', wait_time: '15', wait_for: 'visible', before: '', after: '' }),
      option: 'id',
      getvar: 'res',
      group: 'web',
      description: 'espera la tabla del portal (sin try/catch a proposito)'
    })
  ],
  varsLeer,
  MODULES
);

const varsProcesar = [varRow('url', 'DATOS CONFIG'), varRow('respuesta', 'VALIDACIONES')];
const procesar = robot(
  'procesar_filas',
  'Llena el formulario web por cada fila y anota el resultado en el Excel',
  [
    node('openbrowser', { line: '1.1', command: JSON.stringify({ url: '{url}', id_driver: '', profile: '' }), option: 'chrome', group: 'web', description: 'abre el navegador en el portal' }),
    node('waitforobject', { line: '1.2', command: JSON.stringify({ object: 'campo_nombre', wait_time: '10', wait_for: 'visible', before: '', after: '' }), option: 'id', getvar: 'res', group: 'web', description: 'espera el formulario' }),
    node('sendkey_web', { line: '1.3', command: JSON.stringify({ data: 'campo_nombre', data_type: 'id', text: '{row}' }), option: 'id', group: 'web', description: 'escribe el dato de la fila' }),
    node('clickWeb', { line: '1.4', command: 'action', option: 'id', group: 'web', description: 'envia el formulario' }),
    node('wait', { line: '1.5', command: '30', group: 'system', description: 'espera fija de 30s (a proposito)' }),
    node('trycatch', {
      line: '1.6',
      group: 'logic',
      description: 'control de respuesta',
      children: [node('textObject', { line: '1.6.1', command: '/html/body/div/div/div/form/div/div[1]/div[1]/h5', option: 'xpath', getvar: 'respuesta', group: 'web', description: 'extrae la respuesta' })],
      else: [node('stop_all', { line: '1.6.2', description: 'detiene si falla la lectura (catch sin log, a proposito)' })]
    }),
    node('killdriver', { line: '1.7', group: 'web', description: 'cierra el navegador' })
  ],
  varsProcesar,
  MODULES
);

const varsNotificar = [varRow('destinatarios', 'DATOS CONFIG')];
const notificar = robot(
  'notificar',
  'Envia el resumen por correo con el archivo adjunto',
  [
    node('trycatch', { line: '1', group: 'logic', description: 'bloque de control vacio (a proposito)' }),
    node('sendmail', {
      line: '1.1',
      command: JSON.stringify({ to: '{destinatarios}', subject: 'Reporte de proceso', body: 'Adjunto el reporte del dia' }),
      group: 'email',
      description: 'envia correo con el resumen'
    }),
    node('log_message', { line: '1.2', command: 'Correo enviado a {destinatarios}', option: 'info', group: 'system', description: 'registra el envio' })
  ],
  varsNotificar,
  MODULES
);

const robots = [
  ['main', main],
  ['leer_datos', leerDatos],
  ['procesar_filas', procesar],
  ['notificar', notificar]
];

function mainDemo() {
  fs.rmSync(DEMO, { recursive: true, force: true });
  for (const dir of ['logs', 'logs_bot', 'screenshot', 'resources', 'docs']) {
    fs.mkdirSync(path.join(DEMO, dir), { recursive: true });
  }

  const dbFile = path.join(DEMO, 'robot.db');
  const db = new DatabaseSync(dbFile);
  db.exec(`CREATE TABLE bots (
    id INTEGER PRIMARY KEY, name TEXT, data TEXT,
    description TEXT DEFAULT '', version TEXT DEFAULT '', father TEXT DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, data_type TEXT DEFAULT ''
  )`);
  const insert = db.prepare(
    'INSERT INTO bots (name, data, description, version, father, data_type) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const [name, project] of robots) {
    const encoded = Buffer.from(JSON.stringify(project), 'utf8').toString('base64');
    insert.run(name, encoded, project.project.profile.description, '1.0.0', '', '');
  }
  db.close();

  fs.writeFileSync(
    path.join(DEMO, 'package.json'),
    JSON.stringify(
      {
        name: 'demo_proceso_ventas',
        version: '1.0.0',
        description: 'Proyecto demo para probar rocket_debugger studio',
        author: 'rocket_debugger',
        dependencies: Object.fromEntries(MODULES.map((m) => [m.name, m.version]))
      },
      null,
      2
    ) + '\n'
  );

  process.stdout.write(`Demo creado en ${DEMO}\n`);
}

mainDemo();
