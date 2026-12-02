export const LINT_GUIDES = {
  'missing-subrobot': {
    title: 'Subrobot inexistente en la base',
    why: 'execRocketBotDB busca el nombre exacto en la tabla bots del .db activo. Si no existe o tiene una diferencia de escritura, la ejecucion falla en tiempo de corrida al llegar a esa linea.',
    pattern: `[1] trycatch
  ├─ [1.1] execRocketBotDB "subrobot_existente"
  └─ catch
       └─ [1.2] log_message [error] "Fallo subrobot: {error}"`,
    solution: 'Verifica el nombre exacto del subrobot en el .db, corrige el parametro command de execRocketBotDB o crea el subrobot faltante antes de ejecutar.'
  },
  'empty-trycatch': {
    title: 'Bloque Try/Catch vacio',
    why: 'Un trycatch sin comandos hijos no protege ninguna operacion y oculta la intencion del flujo, ademas de generar ruido estructural y numeracion innecesaria.',
    pattern: `[1] trycatch
  ├─ [1.1] (comandos propensos a fallo: web, excel, db, archivos)
  └─ catch
       └─ [1.2] log_message [error] "Error en bloque: {error}"`,
    solution: 'Mueve dentro de children los comandos que deben quedar protegidos o elimina el bloque trycatch vacio.'
  },
  'catch-without-log': {
    title: 'Bloque Catch sin registro de error',
    why: 'Cuando el try falla y el catch no escribe log_message ni guarda evidencia, el error desaparece sin trazabilidad y obliga a depurar a ciegas.',
    pattern: `[1] trycatch
  ├─ [1.1] (operacion principal)
  └─ catch
       ├─ [1.2] log_message [error] "Error en <paso>: {error}"
       └─ [1.3] (limpieza o stop_all si es critico)`,
    solution: 'Inserta un comando log_message (nivel error) al inicio de la rama else/catch registrando {error} y el paso donde ocurrio.'
  },
  'hardcoded-secret': {
    title: 'Credencial o secreto literal en el flujo',
    why: 'Guardar claves, tokens o passwords en texto plano dentro de variables o comandos expone secretos al compartir el .db y rompe la portabilidad entre ambientes.',
    pattern: `Variable {api_key}: defaultValue = ""
[1] Leer credencial desde entorno / archivo externo / gestor
[2] Usar {api_key} solo en memoria durante la ejecucion`,
    solution: 'Vacia defaultValue/data en la variable o reemplaza el literal en el comando por una variable cargada desde entorno o configuracion externa.'
  },
  'fixed-wait': {
    title: 'Espera fija prolongada',
    why: 'Las esperas fijas (wait >= 10s o time.sleep) ralentizan cada iteracion y siguen fallando si el sistema externo tarda un segundo mas de lo previsto.',
    pattern: `[1] waitforobject (selector, timeout=15s)
[2] evaluateIf {res} == True
  ├─ [2.1] continuar flujo
  └─ else
       └─ [2.2] log_message [error] "Elemento no disponible"`,
    solution: 'Sustituye el wait fijo por waitforobject (web) o un bucle corto con condicion de salida verificable.'
  },
  'python-block': {
    title: 'Script Python extenso embebido',
    why: 'Bloques largos dentro de execScriptPython dificultan leer el flujo, no tienen pruebas unitarias aisladas y complican rastrear excepciones de linea.',
    pattern: `scripts/helper.py (funciones pequenas con manejo de errores)
[1] execScriptPython: importar funcion y asignar resultado con SetVar(...)`,
    solution: 'Extrae la logica reutilizable a un archivo .py externo o dividela en pasos cortos con entradas y salidas claras.'
  },
  'unprotected-risky-command': {
    title: 'Comando externo sin manejo de error',
    why: 'Comandos de web, Excel, correo, base de datos o archivos fallan ante bloqueos, red inestable o selectores cambiantes. Fuera de try/catch y sin on-error detienen el bot sin cerrar recursos ni dejar contexto.',
    pattern: `[1] trycatch
  ├─ [1.1] openbrowser / readxlsx / sendmail / connectdb
  ├─ [1.2] operaciones dependientes
  └─ catch
       ├─ [1.3] log_message [error] "Fallo en paso externo: {error}"
       └─ [1.4] cerrar recursos (killdriver / close)`,
    solution: 'Agrupa la secuencia externa dentro de un bloque trycatch con log_message en el catch, o configura manejo de error explicito en los comandos criticos.'
  },
  'empty-robot': {
    title: 'Robot sin comandos',
    why: 'Un robot vacio confunde la navegacion del proyecto y puede provocar falsos exitos si otro robot lo invoca esperando una salida.',
    pattern: `Eliminar si es residual, o inicializar con:
[1] trycatch -> pasos minimos -> log_message`,
    solution: 'Confirma si el robot esta en desuso para eliminarlo con rb_delete_robot o implementa su flujo minimo.'
  },
  'missing-trycatch': {
    title: 'Robot sin bloque Try/Catch principal',
    why: 'Un flujo con multiples pasos sin un trycatch envolvente termina abruptamente ante cualquier excepcion sin limpiar sesion ni registrar el estado de variables.',
    pattern: `[1] trycatch (envoltura principal del robot)
  ├─ [1.1..1.N] pasos del flujo
  └─ catch
       ├─ [1.N+1] log_message [error] "Error en robot: {error}"
       └─ [1.N+2] limpieza de navegador/archivos`,
    solution: 'Envuelve el flujo principal del robot en un trycatch raiz con registro de error y limpieza en la rama catch.'
  },
  'commands-without-description': {
    title: 'Comandos sin descripcion',
    why: 'En bots largos, comandos sin descripcion obligan a abrir el JSON de cada linea para entender que hace cada paso durante un incidente.',
    pattern: `[1.1] readxlsx · Abrir archivo de facturas del dia
[1.2] execRocketBotDB · Validar columnas obligatorias`,
    solution: 'Agrega descripciones cortas de intencion a los comandos clave (especialmente bloques, modulos, llamadas a subrobots y scripts Python).'
  },
  'unused-variable': {
    title: 'Variable declarada sin uso',
    why: 'Acumular variables sin uso dificulta distinguir que datos forman parte del contrato real entre robots y oculta errores de nombres mal escritos.',
    pattern: `Conservar solo variables referenciadas en comandos, subrobots o contrato expose.`,
    solution: 'Verifica si hubo un error de tipeo en algun comando o elimina la variable con delete-variable.'
  },
  'module-not-installed': {
    title: 'Modulo externo en estado no instalado',
    why: 'El robot declara un modulo que no aparece como Installed; al ejecutar en otro equipo o en Studio fallara al resolver sus comandos.',
    pattern: `project.modules: [{ name: "<modulo>", status: "Installed", version: "<ver>" }]`,
    solution: 'Instala el modulo faltante en Rocketbot Studio y valida la version compatible antes de desplegar.'
  },
  'module-not-declared': {
    title: 'Modulo usado pero no declarado en project.modules',
    why: 'El flujo invoca comandos de un modulo que no figura en project.modules, por lo que al migrar el proyecto Studio puede no detectar esa dependencia.',
    pattern: `project.modules incluye el modulo usado con su version actual.`,
    solution: 'Declara el modulo faltante mediante add-module en rb_plan_patch o reabre y guarda el robot en Studio.'
  },
  'orphan-robot': {
    title: 'Robot sin invocadores en el proyecto',
    why: 'Ningun otro robot llama a este flujo (y no es main). Puede ser un punto de entrada secundario o codigo muerto que desactualiza el proyecto.',
    pattern: `Documentar en profile.description si es punto de entrada independiente, o retirar si es obsoleto.`,
    solution: 'Confirma si se ejecuta de forma directa (documentarlo en la descripcion) o retirarlo si quedo huerfano tras un refactor.'
  }
};

export function guideForRule(rule) {
  return (
    LINT_GUIDES[rule] || {
      title: rule,
      why: 'Hallazgo detectado por las reglas de analisis estatico del flujo.',
      pattern: 'Revisar el comando o bloque senalado y validar manejo de errores y contrato de variables.',
      solution: 'Inspecciona la linea afectada y aplica el ajuste minimo con rb_plan_patch.'
    }
  );
}
