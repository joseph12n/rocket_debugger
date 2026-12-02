import crypto from 'node:crypto';
import fs from 'node:fs';
import { dbPathFor, writeRobot } from './db.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function allArrays(commands) {
  const arrays = [commands];
  for (const node of commands) {
    if (Array.isArray(node.children) && node.children.length) arrays.push(...allArrays(node.children));
    if (Array.isArray(node.else) && node.else.length) arrays.push(...allArrays(node.else));
  }
  return arrays;
}

export function locateCommand(commands, idOrLine) {
  const needle = String(idOrLine);
  for (const arr of allArrays(commands)) {
    const idx = arr.findIndex((c) => c.id === needle || String(c.line) === needle);
    if (idx >= 0) return { arr, idx, node: arr[idx] };
  }
  return null;
}

function resolveRef(ref, createdIds) {
  if (typeof ref === 'string' && ref.startsWith('@')) {
    const key = ref.slice(1);
    if (createdIds[key]) return createdIds[key];
    throw new Error(`Referencia tempId no encontrada: ${ref}`);
  }
  return ref;
}

export function renumberTree(arr, prefix = '') {
  arr.forEach((node, i) => {
    node.index = i;
    node.line = prefix ? `${prefix}.${i + 1}` : i + 1;
    const linePrefix = String(node.line);
    if (Array.isArray(node.children) && node.children.length) renumberTree(node.children, linePrefix);
    if (Array.isArray(node.else) && node.else.length) renumberTree(node.else, `${linePrefix}.else`);
  });
}

function setChange(changes, pathLabel, before, after) {
  changes.push({ path: pathLabel, before, after });
}

const FLAG_KEYS = [
  'stop_onerror',
  'run_onerror',
  'stop_robot_onerror',
  'run_onerror_robot',
  'run_when',
  'execute',
  'execute_debugg',
  'mode_live'
];

const EXTRA_CMD_KEYS = ['var', 'getvar', 'option', 'module', 'modal', 'img', 'message', 'screenshot', 'extra'];

export function planPatch(robotProject, ops) {
  if (!robotProject || !robotProject.project) throw new Error('Robot sin estructura project');
  const project = clone(robotProject);
  const proj = project.project;
  const commands = proj.commands || (proj.commands = []);
  const changes = [];
  const createdIds = {};
  const robotName = proj.profile?.name || 'robot';
  let touchedStructure = false;

  for (const op of ops || []) {
    switch (op.op) {
      case 'set-description': {
        if (op.commandId) {
          const cid = resolveRef(op.commandId, createdIds);
          const hit = locateCommand(commands, cid);
          if (!hit) throw new Error(`Comando no encontrado: ${cid}`);
          setChange(changes, `${robotName} · comando ${hit.node.line || hit.node.id} descripcion`, hit.node.description || '', op.text || '');
          hit.node.description = op.text || '';
        } else {
          proj.profile = proj.profile || {};
          const before = proj.profile.description || '';
          const after = op.text || '';
          proj.profile.description = after;
          setChange(changes, `${robotName} · descripcion del robot`, before, after);
        }
        break;
      }
      case 'set-flags': {
        const cid = resolveRef(op.commandId, createdIds);
        const hit = locateCommand(commands, cid);
        if (!hit) throw new Error(`Comando no encontrado: ${cid}`);
        for (const key of FLAG_KEYS) {
          if (op.flags && Object.prototype.hasOwnProperty.call(op.flags, key)) {
            const before = hit.node[key];
            hit.node[key] = op.flags[key];
            setChange(changes, `comando ${hit.node.line || hit.node.id} ${key}`, before, op.flags[key]);
          }
        }
        break;
      }
      case 'update-command': {
        const cid = resolveRef(op.commandId, createdIds);
        const hit = locateCommand(commands, cid);
        if (!hit) throw new Error(`Comando no encontrado: ${cid}`);
        const fields = op.fields || {};
        const allowed = ['father', 'group', 'description', 'command', ...FLAG_KEYS, ...EXTRA_CMD_KEYS];
        let changed = false;
        for (const [k, v] of Object.entries(fields)) {
          if (!allowed.includes(k)) throw new Error(`Campo no permitido en update-command: ${k}`);
          if (k === 'command') {
            const before = hit.node.command;
            let after;
            if (op.mergeCommand && typeof v === 'object' && v !== null) {
              let existing = {};
              try {
                existing = JSON.parse(hit.node.command || '{}');
              } catch {
                throw new Error(`El comando ${cid} no tiene payload JSON para mergeCommand`);
              }
              after = JSON.stringify({ ...existing, ...v });
            } else {
              after = typeof v === 'string' ? v : JSON.stringify(v);
            }
            hit.node.command = after;
            setChange(changes, `comando ${hit.node.line || hit.node.id} command`, before, after);
            changed = true;
          } else {
            const before = hit.node[k];
            hit.node[k] = v;
            setChange(changes, `comando ${hit.node.line || hit.node.id} ${k}`, before, v);
            changed = true;
          }
        }
        if (!changed) throw new Error('update-command requiere al menos un campo en fields');
        break;
      }
      case 'update-module-params': {
        const cid = resolveRef(op.commandId, createdIds);
        const hit = locateCommand(commands, cid);
        if (!hit) throw new Error(`Comando no encontrado: ${cid}`);
        let payload;
        try {
          payload = JSON.parse(hit.node.command || '{}');
        } catch {
          throw new Error(`El comando ${cid} no tiene payload JSON de modulo`);
        }
        let changed = false;
        for (const [k, v] of Object.entries(op.params || {})) {
          const before = payload[k];
          payload[k] = v;
          setChange(changes, `comando ${hit.node.line || hit.node.id} ${k}`, before, v);
          changed = true;
        }
        if (!changed) throw new Error('params vacio');
        hit.node.command = JSON.stringify(payload);
        break;
      }
      case 'delete-command': {
        const cid = resolveRef(op.commandId, createdIds);
        const hit = locateCommand(commands, cid);
        if (!hit) throw new Error(`Comando no encontrado: ${cid}`);
        hit.arr.splice(hit.idx, 1);
        touchedStructure = true;
        setChange(changes, `comando ${hit.node.line || hit.node.id}`, hit.node.title || hit.node.father, '(eliminado)');
        break;
      }
      case 'insert-module': {
        const spec = op.command || {};
        if (!spec.module_name || !spec.module) throw new Error('insert-module requiere command.module_name y command.module');
        const payload = { ...spec };
        const id = crypto.randomUUID();
        const node = {
          father: 'module',
          command: JSON.stringify(payload),
          id,
          group: spec.group || 'scripts',
          mode_live: false,
          children: [],
          else: [],
          execute: 2,
          execute_debugg: 0,
          index: 0,
          img: '',
          message: '',
          screenshot: '',
          extra: [],
          stop_onerror: op.stop_onerror === true,
          run_onerror: op.run_onerror === true,
          stop_robot_onerror: op.stop_robot_onerror === true,
          run_onerror_robot: op.run_onerror_robot || '',
          run_when: op.run_when || 'True',
          module: spec.module,
          description: op.description || ''
        };
        if (op.tempId) createdIds[String(op.tempId)] = id;
        if (op.parentId) {
          const pid = resolveRef(op.parentId, createdIds);
          const hit = locateCommand(commands, pid);
          if (!hit) throw new Error(`Comando padre no encontrado: ${pid}`);
          const branch = op.branch === 'else';
          const target = branch ? (hit.node.else = hit.node.else || []) : (hit.node.children = hit.node.children || []);
          const at = Number.isInteger(op.index) ? Math.max(0, Math.min(op.index, target.length)) : target.length;
          target.splice(at, 0, node);
          setChange(changes, `comando ${hit.node.line || hit.node.id} ${branch ? 'else' : 'children'}[${at}]`, '(nuevo)', `${spec.module_name}.${spec.module} (id=${id})`);
        } else {
          const at = Number.isInteger(op.index) ? Math.max(0, Math.min(op.index, commands.length)) : commands.length;
          commands.splice(at, 0, node);
          setChange(changes, `root[${at}]`, '(nuevo)', `${spec.module_name}.${spec.module} (id=${id})`);
        }
        touchedStructure = true;
        break;
      }
      case 'insert-command': {
        if (!op.father) throw new Error('insert-command requiere "father" (nombre interno del comando)');
        const payload = op.command === undefined ? '' : op.command;
        const id = crypto.randomUUID();
        const node = {
          father: String(op.father),
          command: typeof payload === 'string' ? payload : JSON.stringify(payload),
          id,
          group: op.group || 'system',
          mode_live: op.mode_live === true,
          children: [],
          else: [],
          execute: op.execute ?? 2,
          execute_debugg: op.execute_debugg ?? 0,
          index: 0,
          img: '',
          message: '',
          screenshot: '',
          extra: [],
          stop_onerror: op.stop_onerror === true,
          run_onerror: op.run_onerror === true,
          stop_robot_onerror: op.stop_robot_onerror === true,
          run_onerror_robot: op.run_onerror_robot || '',
          run_when: op.run_when || 'True',
          description: op.description || ''
        };
        for (const key of EXTRA_CMD_KEYS) {
          if (op[key] !== undefined) node[key] = op[key];
        }
        if (op.tempId) createdIds[String(op.tempId)] = id;
        if (op.parentId) {
          const pid = resolveRef(op.parentId, createdIds);
          const hit = locateCommand(commands, pid);
          if (!hit) throw new Error(`Comando padre no encontrado: ${pid}`);
          const branch = op.branch === 'else';
          const target = branch ? (hit.node.else = hit.node.else || []) : (hit.node.children = hit.node.children || []);
          const at = Number.isInteger(op.index) ? Math.max(0, Math.min(op.index, target.length)) : target.length;
          target.splice(at, 0, node);
          setChange(
            changes,
            `comando ${hit.node.line || hit.node.id} ${branch ? 'else' : 'children'}[${at}]`,
            '(nuevo)',
            `${op.father} (id=${id}) -> ${JSON.stringify(payload).slice(0, 60)}`
          );
        } else {
          const at = Number.isInteger(op.index) ? Math.max(0, Math.min(op.index, commands.length)) : commands.length;
          commands.splice(at, 0, node);
          setChange(changes, `root[${at}]`, '(nuevo)', `${op.father} (id=${id}) -> ${JSON.stringify(payload).slice(0, 60)}`);
        }
        touchedStructure = true;
        break;
      }
      case 'move-command': {
        const cid = resolveRef(op.commandId, createdIds);
        const hit = locateCommand(commands, cid);
        if (!hit) throw new Error(`Comando no encontrado: ${cid}`);
        const from = hit.idx;
        const moving = hit.node;
        hit.arr.splice(from, 1);

        let destArr = hit.arr;
        let destLabel = 'mismo bloque';
        if (op.targetParentId === null || op.targetParentId === 'root') {
          destArr = commands;
          destLabel = 'root';
        } else if (op.targetParentId) {
          const pid = resolveRef(op.targetParentId, createdIds);
          const parentHit = locateCommand(commands, pid);
          if (!parentHit) throw new Error(`Comando padre destino no encontrado: ${pid}`);
          const branch = op.targetBranch === 'else';
          destArr = branch ? (parentHit.node.else = parentHit.node.else || []) : (parentHit.node.children = parentHit.node.children || []);
          destLabel = `${parentHit.node.line || parentHit.node.id}.${branch ? 'else' : 'children'}`;
        }
        const at = Number.isInteger(op.toIndex) ? Math.max(0, Math.min(op.toIndex, destArr.length)) : destArr.length;
        destArr.splice(at, 0, moving);
        touchedStructure = true;
        setChange(changes, `comando ${moving.father || moving.id}`, `indice ${from}`, `${destLabel}[${at}]`);
        break;
      }
      case 'renumber-tree': {
        touchedStructure = true;
        setChange(changes, `${robotName} · arbol`, 'renumerar', 'line + index normalizados');
        break;
      }
      case 'add-variable': {
        if (!op.name) throw new Error('add-variable requiere "name"');
        const vars = Array.isArray(proj.vars) ? proj.vars : (proj.vars = []);
        if (vars.some((v) => v.name === op.name)) throw new Error(`La variable ${op.name} ya existe`);
        const nueva = {
          name: String(op.name),
          data: op.data === undefined ? '' : op.data,
          type: op.type || 'string',
          category: op.category || '',
          status: op.status !== undefined ? String(op.status) : '0',
          constant: op.constant === true,
          defaultValue: op.defaultValue === undefined ? '' : op.defaultValue,
          disabled: op.disabled === true,
          index: String(vars.length),
          id: crypto.randomUUID()
        };
        vars.push(nueva);
        setChange(changes, `variable {${op.name}}`, '(nueva)', `${nueva.type} data=${JSON.stringify(nueva.data)} default=${JSON.stringify(nueva.defaultValue)}`);
        break;
      }
      case 'update-variable': {
        const vars = Array.isArray(proj.vars) ? proj.vars : [];
        const hit = vars.find((v) => v.name === op.name);
        if (!hit) throw new Error(`Variable no encontrada: ${op.name}`);
        let changed = false;
        if (op.newName && op.newName !== hit.name) {
          if (vars.some((v) => v.name === op.newName)) throw new Error(`Ya existe una variable llamada ${op.newName}`);
          setChange(changes, `variable {${hit.name}} name`, hit.name, op.newName);
          hit.name = String(op.newName);
          changed = true;
        }
        for (const key of ['data', 'defaultValue', 'type', 'category', 'status']) {
          if (Object.prototype.hasOwnProperty.call(op, key)) {
            setChange(changes, `variable {${hit.name}} ${key}`, hit[key], op[key]);
            hit[key] = op[key];
            changed = true;
          }
        }
        for (const key of ['constant', 'disabled']) {
          if (Object.prototype.hasOwnProperty.call(op, key)) {
            const val = Boolean(op[key]);
            setChange(changes, `variable {${hit.name}} ${key}`, hit[key], val);
            hit[key] = val;
            changed = true;
          }
        }
        if (!changed) throw new Error('update-variable requiere al menos un campo a modificar');
        break;
      }
      case 'delete-variable': {
        const vars = Array.isArray(proj.vars) ? proj.vars : [];
        const idx = vars.findIndex((v) => v.name === op.name);
        if (idx < 0) throw new Error(`Variable no encontrada: ${op.name}`);
        vars.splice(idx, 1);
        vars.forEach((v, i) => (v.index = String(i)));
        setChange(changes, `variable {${op.name}}`, 'existe', '(eliminada)');
        break;
      }
      case 'set-variable-default': {
        const vars = Array.isArray(proj.vars) ? proj.vars : [];
        const hit = vars.find((v) => v.name === op.name);
        if (!hit) throw new Error(`Variable no encontrada: ${op.name}`);
        const before = hit.defaultValue;
        hit.defaultValue = op.value;
        setChange(changes, `variable {${op.name}} defaultValue`, before, op.value);
        break;
      }
      case 'add-module': {
        if (!op.name) throw new Error('add-module requiere "name"');
        proj.modules = Array.isArray(proj.modules) ? proj.modules : [];
        const existing = proj.modules.find((m) => String(m.name || '').toLowerCase() === String(op.name).toLowerCase());
        const entry = { name: String(op.name), version: String(op.version || ''), ...(op.url ? { url: String(op.url) } : {}) };
        if (existing) {
          const before = clone(existing);
          Object.assign(existing, entry);
          setChange(changes, `modulo ${op.name}`, before, entry);
        } else {
          proj.modules.push(entry);
          setChange(changes, 'project.modules', '(ausente)', entry);
        }
        break;
      }
      case 'remove-module': {
        if (!op.name) throw new Error('remove-module requiere "name"');
        proj.modules = Array.isArray(proj.modules) ? proj.modules : [];
        const idx = proj.modules.findIndex((m) => String(m.name || '').toLowerCase() === String(op.name).toLowerCase());
        if (idx < 0) throw new Error(`Modulo no declarado: ${op.name}`);
        const [removed] = proj.modules.splice(idx, 1);
        setChange(changes, 'project.modules', removed, '(eliminado)');
        break;
      }
      case 'set-modules': {
        if (!Array.isArray(op.modules)) throw new Error('set-modules requiere array "modules"');
        const before = clone(proj.modules || []);
        proj.modules = op.modules.map((m) =>
          typeof m === 'string'
            ? { name: m, version: '' }
            : { name: String(m.name), version: String(m.version || ''), ...(m.url ? { url: String(m.url) } : {}) }
        );
        setChange(changes, 'project.modules', before, proj.modules);
        break;
      }
      case 'set-profile': {
        proj.profile = proj.profile || {};
        for (const key of ['name', 'description', 'log_destination', 'deactivate_log']) {
          if (Object.prototype.hasOwnProperty.call(op, key)) {
            const before = proj.profile[key];
            proj.profile[key] = op[key];
            setChange(changes, `profile.${key}`, before, op[key]);
          }
        }
        break;
      }
      case 'set-expose': {
        proj.expose = proj.expose || {};
        for (const key of ['title', 'description', 'form']) {
          if (Object.prototype.hasOwnProperty.call(op, key)) {
            const before = proj.expose[key];
            proj.expose[key] = op[key];
            setChange(changes, `expose.${key}`, before, op[key]);
          }
        }
        break;
      }
      default:
        throw new Error(`Operacion desconocida: ${op.op}`);
    }
  }

  if (touchedStructure) {
    renumberTree(commands);
  }

  return { project, changes, createdIds };
}

export function applyPatch(projectOrDb, robotRow, ops, { confirm = false, backupsDir, label = 'patch' } = {}) {
  if (!confirm) {
    throw new Error(
      'Escritura bloqueada: esta operacion modifica el .db. Repite con confirm=true despues de mostrar el diff al usuario.'
    );
  }
  const { project, changes, createdIds } = planPatch(robotRow.project, ops);
  const written = writeRobot(projectOrDb, robotRow.name, project, {
    apply: true,
    backupsDir,
    label,
    rowId: robotRow.id ?? null
  });
  return { robot: robotRow.name, rowId: robotRow.id ?? null, changes, createdIds, backup: written.backup, bytes: written.bytes };
}

export function restoreBackup(projectOrDb, backupPath, { confirm = false } = {}) {
  if (!confirm) throw new Error('Restauracion bloqueada: repite con confirm=true.');
  if (!fs.existsSync(backupPath)) throw new Error(`No existe el backup: ${backupPath}`);
  const target = dbPathFor(projectOrDb);
  const safety = `${target}.before-restore-${Date.now()}`;
  if (fs.existsSync(target)) fs.copyFileSync(target, safety);
  fs.copyFileSync(backupPath, target);
  return { restored: backupPath, target, safetyCopy: safety };
}
