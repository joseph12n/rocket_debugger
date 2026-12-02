import { linearize } from './map.js';

const SECRET_RE = /(pass(word|wd)?|clave|contrase(n|ña)|secret|token|api[_ -]?key|credential|credencial)/i;
const SECRET_ASSIGN_RE = /(password|passwd|pwd|token|secret|api[_-]?key|clave|contrasena|contraseña)\s*[=:]\s*['"][^'"]{3,}['"]/i;
const LOG_COMMANDS = new Set(['log_message', 'savedatafile']);
const LOG_PYTHON_RE = /\b(print|log|SetVar\(['"]?\w*log)/i;

function px(node, extra) {
  return {
    robot: node.robot,
    line: node.line,
    commandId: node.id,
    type: node.type,
    title: node.title,
    ...extra
  };
}

function insideTryCatch(stack) {
  return stack.some((s) => s.type === 'trycatch');
}

export function lintRobots(robots) {
  const findings = [];
  const robotNames = new Set(robots.map((r) => r.name));
  const callers = new Map();
  const globallyUsed = new Set();

  for (const model of robots) {
    model._linear = linearize(model);
    for (const v of model.usedVars || []) globallyUsed.add(v);
    for (const node of model._linear) {
      if (node.subRobot) {
        if (!callers.has(node.subRobot)) callers.set(node.subRobot, new Set());
        callers.get(node.subRobot).add(model.name);
      }
    }
  }

  const riskySeen = new Map();

  for (const model of robots) {
    const nodes = model._linear;
    const stackFor = (node) => {
      const stack = [];
      let current = node;
      while (current && current.parentId) {
        const parent = model.commandIndex.get(current.parentId);
        if (!parent) break;
        stack.unshift(parent);
        current = parent;
      }
      return stack;
    };

    for (const node of nodes) {
      node.robot = model.name;
      const stack = stackFor(node);

      if ((node.type === 'execRocketBotDB' || node.subRobot) && !robotNames.has(node.subRobot)) {
        findings.push(
          px(node, {
            rule: 'missing-subrobot',
            severity: 'error',
            message: `Llama al robot "${node.subRobot}" que no existe en la base`,
            fix: 'Corregir el nombre o crear el robot faltante antes de ejecutar.'
          })
        );
      }

      if (node.type === 'trycatch') {
        if (!node.children || node.children.length === 0) {
          findings.push(
            px(node, {
              rule: 'empty-trycatch',
              severity: 'error',
              message: 'Try/Catch sin comandos en el bloque try',
              fix: 'Eliminar el bloque o mover dentro los comandos que pueden fallar.'
            })
          );
        }
        const catchBlock = node.else || [];
        const hasLog = catchBlock.some(
          (c) => LOG_COMMANDS.has(c.type) || (c.type === 'execScriptPython' && LOG_PYTHON_RE.test(c.command || ''))
        );
        if (catchBlock.length && !hasLog) {
          findings.push(
            px(node, {
              rule: 'catch-without-log',
              severity: 'warn',
              message: 'El catch no registra el error (no hay log_message ni escritura de log)',
              fix: 'Agregar log_message con {error} o escribir el detalle en el log del robot.'
            })
          );
        }
      }

      if (SECRET_ASSIGN_RE.test(node.command || '')) {
        findings.push(
          px(node, {
            rule: 'hardcoded-secret',
            severity: 'error',
            message: 'Posible credencial escrita literalmente en un comando',
            fix: 'Mover a variable de configuracion o al gestor de credenciales.'
          })
        );
      }

      if (node.type === 'wait') {
        const seconds = Number(String(node.command || '').trim());
        if (Number.isFinite(seconds) && seconds >= 10) {
          findings.push(
            px(node, {
              rule: 'fixed-wait',
              severity: 'info',
              message: `Espera fija de ${seconds}s`,
              fix: 'Sustituir por waitforobject o espera activa sobre una condicion.'
            })
          );
        }
      }

      if (node.type === 'execScriptPython') {
        const code = String(node.command || '');
        const lines = code.split('\n').length;
        if (lines > 25) {
          findings.push(
            px(node, {
              rule: 'python-block',
              severity: 'info',
              message: `Bloque Python de ${lines} lineas dentro del flujo`,
              fix: 'Extraer a funcion/modulo para testearlo y versionarlo aparte.'
            })
          );
        }
        const sleep = code.match(/time\.sleep\(\s*(\d+(?:\.\d+)?)\s*\)/);
        if (sleep && Number(sleep[1]) >= 10) {
          findings.push(
            px(node, {
              rule: 'fixed-wait',
              severity: 'info',
              message: `time.sleep(${sleep[1]}) dentro de Python`,
              fix: 'Reemplazar por espera activa con condicion de salida.'
            })
          );
        }
      }

      if (node.risky && !insideTryCatch(stack)) {
        const seen = riskySeen.get(model.name) || 0;
        if (seen < 6) {
          findings.push(
            px(node, {
              rule: 'unprotected-risky-command',
              severity: 'warn',
              message: `Comando de ${node.group} fuera de try/catch y sin manejo de error`,
              fix: 'Envolver en try/catch o configurar on-error del comando.'
            })
          );
        }
        riskySeen.set(model.name, seen + 1);
      }
    }

    if (nodes.length === 0) {
      findings.push({
        robot: model.name,
        rule: 'empty-robot',
        severity: 'warn',
        message: 'El robot no tiene comandos',
        fix: 'Eliminarlo o completar el flujo.'
      });
    }

    if (model.stats.commands > 8 && model.stats.trycatch === 0) {
      findings.push({
        robot: model.name,
        rule: 'missing-trycatch',
        severity: 'warn',
        message: `Robot de ${model.stats.commands} comandos sin try/catch`,
        fix: 'Envolver el flujo principal en try/catch con log en el catch.'
      });
    }

    const noDesc = nodes.filter((n) => !n.description).length;
    if (noDesc > 0) {
      findings.push({
        robot: model.name,
        rule: 'commands-without-description',
        severity: 'info',
        message: `${noDesc} de ${nodes.length} comandos sin descripcion`,
        fix: 'Describir comandos clave para que el flujo sea mantenible.'
      });
    }

    for (const v of model.vars) {
      if (!v.used && !globallyUsed.has(v.name) && !v.disabled) {
        findings.push({
          robot: model.name,
          rule: 'unused-variable',
          severity: 'info',
          message: `Variable {${v.name}} declarada y nunca usada`,
          fix: 'Eliminarla o usarla en el flujo.'
        });
      }
      if (SECRET_RE.test(v.name) && String(v.defaultValue ?? '').trim() !== '') {
        findings.push({
          robot: model.name,
          rule: 'hardcoded-secret',
          severity: 'error',
          message: `La variable {${v.name}} guarda un valor sensible por defecto`,
          fix: 'Dejar el valor vacio y pedirlo en configuracion o usar credenciales.'
        });
      }
    }

    for (const m of model.modules) {
      if (m.status && m.status.toLowerCase() !== 'installed') {
        findings.push({
          robot: model.name,
          rule: 'module-not-installed',
          severity: 'warn',
          message: `Modulo ${m.name} en estado "${m.status}"`,
          fix: 'Instalar el modulo en Studio antes de desplegar.'
        });
      }
    }

    const declared = new Set(model.modules.map((m) => m.name));
    for (const moduleName of model.moduleNames) {
      if (moduleName && !declared.has(moduleName)) {
        findings.push({
          robot: model.name,
          rule: 'module-not-declared',
          severity: 'warn',
          message: `El flujo usa el modulo ${moduleName} pero no figura en project.modules`,
          fix: 'Reabrir y guardar el robot en Studio para refrescar la declaracion de modulos.'
        });
      }
    }
  }

  for (const model of robots) {
    if (model.name.toLowerCase() === 'main') continue;
    const called = callers.get(model.name);
    if (!called || called.size === 0) {
      findings.push({
        robot: model.name,
        rule: 'orphan-robot',
        severity: 'info',
        message: 'Ningun otro robot lo llama (no es main)',
        fix: 'Confirmar si es un robot de entrada o codigo muerto.'
      });
    }
  }

  const counts = { error: 0, warn: 0, info: 0 };
  for (const f of findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  const score = Math.max(0, 100 - counts.error * 12 - counts.warn * 5 - counts.info * 1);

  return { findings, counts, score, robots: robots.length };
}

export function summarizeFindings(result, { limit = 40 } = {}) {
  const byRobot = new Map();
  for (const f of result.findings) {
    if (!byRobot.has(f.robot)) byRobot.set(f.robot, []);
    byRobot.get(f.robot).push(f);
  }
  const severityRank = { error: 0, warn: 1, info: 2 };
  const lines = [];
  lines.push(
    `Salud del flujo: ${result.score}/100 · ${result.counts.error} errores, ${result.counts.warn} avisos, ` +
      `${result.counts.info} sugerencias (${result.robots} robots)`
  );
  let shown = 0;
  for (const [robot, list] of byRobot) {
    list.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
    lines.push(`\n${robot}:`);
    for (const f of list) {
      if (shown >= limit) break;
      const loc = f.line ? ` [${f.line}]` : '';
      const id = f.commandId ? ` (${f.commandId.slice(0, 8)})` : '';
      lines.push(`  ${f.severity.toUpperCase().padEnd(5)} ${f.rule}${loc}${id}: ${f.message}`);
      if (f.fix) lines.push(`        -> ${f.fix}`);
      shown++;
    }
    if (shown >= limit) break;
  }
  if (result.findings.length > shown) lines.push(`\n… y ${result.findings.length - shown} hallazgos mas (usa rb_lint con regla o robot).`);
  return lines.join('\n');
}
