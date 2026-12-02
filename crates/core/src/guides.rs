use std::collections::BTreeMap;

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct RuleGuide {
    pub id: &'static str,
    pub title: &'static str,
    pub severity: &'static str,
    pub kind: &'static str,
    pub why: &'static str,
    pub pattern: &'static str,
    pub solution: &'static str,
}

const GUIDES: &[RuleGuide] = &[
    RuleGuide {
        id: "LINEA_COLISION",
        title: "Lineas duplicadas en el flujo",
        severity: "alta",
        kind: "accionable",
        why: "Dos o mas nodos comparten la misma etiqueta de linea (por ejemplo entre try y catch). Direccionar cambios o diagnosticos por linea puede afectar el nodo equivocado.",
        pattern: "Direccionar siempre por UUID de nodo (id) y renumerar el arbol antes de editar por linea.",
        solution: "Usa el id de nodo para cualquier parche y ejecuta renumber-tree para restaurar numeracion unica.",
    },
    RuleGuide {
        id: "CATCH_VACIO",
        title: "Try/Catch con rama catch vacia",
        severity: "alta",
        kind: "accionable",
        why: "Cuando falla un comando dentro del try y la rama else/catch esta vacia, la excepcion se traga en silencio sin registro ni recuperacion.",
        pattern: "[1] trycatch\n  |- [1.1] operacion externa\n  +- catch\n       +- [1.2] log_message [error] \"Error: {error}\"",
        solution: "Agrega log_message en el catch registrando {error} y la accion de limpieza o detencion controlada.",
    },
    RuleGuide {
        id: "TRY_VACIO",
        title: "Bloque Try sin comandos",
        severity: "alta",
        kind: "accionable",
        why: "Un bloque trycatch sin hijos en el try no protege ninguna operacion y ensucia la estructura del flujo.",
        pattern: "[1] trycatch\n  |- [1.1] comandos que pueden fallar\n  +- catch\n       +- [1.2] log_message [error] \"{error}\"",
        solution: "Mueve dentro del try los comandos que deben quedar protegidos o elimina el bloque vacio.",
    },
    RuleGuide {
        id: "CATCH_SIN_LOG",
        title: "Catch sin registro de error",
        severity: "media",
        kind: "accionable",
        why: "El bloque catch ejecuta acciones pero no deja evidencia en logs (log_message ni archivo), lo que dificulta rastrear fallos en produccion.",
        pattern: "[1] trycatch\n  |- [1.1] operacion principal\n  +- catch\n       |- [1.2] log_message [error] \"Fallo en paso: {error}\"\n       +- [1.3] limpieza o stop_all",
        solution: "Inserta log_message al inicio del catch indicando el paso afectado y la variable {error}.",
    },
    RuleGuide {
        id: "SUBROBOT_INEXISTENTE",
        title: "Llamada a subrobot inexistente",
        severity: "alta",
        kind: "accionable",
        why: "execRocketBotDB busca el nombre exacto en la tabla bots del .db activo. Si no existe o difiere en escritura, el robot falla al llegar a esta linea.",
        pattern: "[1] trycatch\n  |- [1.1] execRocketBotDB \"subrobot_existente\"\n  +- catch\n       +- [1.2] log_message [error] \"Fallo subrobot: {error}\"",
        solution: "Corrige el nombre en execRocketBotDB o crea el subrobot faltante antes de ejecutar.",
    },
    RuleGuide {
        id: "SECRETO_LITERAL",
        title: "Credencial o secreto escrito literalmente",
        severity: "alta",
        kind: "accionable",
        why: "Guardar passwords, tokens o API keys en texto plano en variables o parametros expone credenciales al compartir el .db y rompe la portabilidad entre ambientes.",
        pattern: "Variable {api_key}: defaultValue = \"\"\n[1] Cargar credencial desde entorno / archivo externo / gestor\n[2] Consumir {api_key} en memoria",
        solution: "Vacia el valor literal de la variable o comando y carga la credencial desde entorno o configuracion segura.",
    },
    RuleGuide {
        id: "RUTA_MIGRADA",
        title: "Ruta declarada no existe en este equipo",
        severity: "alta",
        kind: "accionable",
        why: "Una ruta declarada en variables o parametros apunta a una carpeta de otro equipo que no existe localmente, provocando fallos al leer o guardar archivos.",
        pattern: "Variable {base_dir} = \"%base_path%\" o ruta local equivalente verificada",
        solution: "Remapea la carpeta faltante a la ruta local equivalente y aplica el cambio con rb_plan_patch.",
    },
    RuleGuide {
        id: "RUTA_ABSOLUTA",
        title: "Ruta absoluta dependiente de maquina",
        severity: "media",
        kind: "accionable",
        why: "Las rutas con letra de unidad fija (C:\\ o D:\\) se rompen al mover el bot a otro usuario, servidor o VM.",
        pattern: "Usar {base_path} o variables de configuracion externas para construir rutas relativas.",
        solution: "Sustituye la ruta absoluta literal por una variable de configuracion o %base_path%.",
    },
    RuleGuide {
        id: "COMANDO_RIESGOSO",
        title: "Comando externo sin manejo de error",
        severity: "media",
        kind: "accionable",
        why: "Comandos de web, Excel, correo, DB o archivos fallan ante red lenta, bloqueos o cambios de UI. Sin trycatch ni on-error cortan la corrida sin cerrar recursos.",
        pattern: "[1] trycatch\n  |- [1.1] openbrowser / readxlsx / sendmail / connectdb\n  +- catch\n       |- [1.2] log_message [error] \"{error}\"\n       +- [1.3] cerrar recursos (killdriver / close)",
        solution: "Envuelve la secuencia externa dentro de un trycatch con log y cierre de recursos en el catch.",
    },
    RuleGuide {
        id: "MODULO_NO_DECLARADO",
        title: "Modulo usado no declarado en project.modules",
        severity: "media",
        kind: "accionable",
        why: "El flujo ejecuta comandos de un modulo externo que no figura en project.modules, por lo que al migrar el proyecto puede faltar esa dependencia.",
        pattern: "project.modules incluye cada modulo utilizado con su version instalada.",
        solution: "Agrega el modulo a project.modules mediante add-module o reabre y guarda el robot en Studio.",
    },
    RuleGuide {
        id: "ESPERA_FIJA",
        title: "Espera fija prolongada",
        severity: "baja",
        kind: "higiene",
        why: "Un wait >= 10s o time.sleep ralentiza cada iteracion y sigue fallando si la aplicacion externa tarda mas de lo previsto.",
        pattern: "[1] waitforobject (selector, timeout=15s)\n[2] evaluateIf {res} == True",
        solution: "Reemplaza la espera fija por waitforobject o una espera activa sobre una condicion verificable.",
    },
    RuleGuide {
        id: "BLOQUE_PYTHON",
        title: "Bloque Python extenso embebido",
        severity: "baja",
        kind: "higiene",
        why: "Scripts Python largos dentro de execScriptPython dificultan depurar lineas, revisar diffs y probar la logica de forma aislada.",
        pattern: "Extraer funciones a modulo .py externo e invocarlas desde execScriptPython asignando SetVar.",
        solution: "Extrae la logica compleja a un script externo versionado o dividela en pasos cortos.",
    },
    RuleGuide {
        id: "SIN_TRY",
        title: "Robot sin bloque Try/Catch",
        severity: "media",
        kind: "higiene",
        why: "Sin ningun trycatch, cualquier excepcion detiene el robot abruptamente sin registrar contexto ni limpiar sesiones abiertas.",
        pattern: "[1] trycatch\n  |- [1.1..1.N] flujo principal\n  +- catch\n       +- [1.N+1] log_message [error] \"{error}\"",
        solution: "Envuelve el bloque principal del robot en un trycatch con registro de error en el catch.",
    },
    RuleGuide {
        id: "IF_SIN_ELSE",
        title: "Condicional If sin rama else",
        severity: "baja",
        kind: "higiene",
        why: "Cuando la condicion no se cumple no existe una ruta explicita ni aviso en log, dificultando confirmar por que se omitio el bloque.",
        pattern: "[1] evaluateIf {condicion}\n  |- [1.1] ruta positiva\n  +- else\n       +- [1.2] log_message [warning] \"Condicion no cumplida\"",
        solution: "Agrega rama else con manejo o log si el camino alternativo es relevante.",
    },
    RuleGuide {
        id: "ANIDAMIENTO",
        title: "Anidamiento profundo en el arbol",
        severity: "media",
        kind: "higiene",
        why: "Niveles de anidamiento >= 4 complican seguir el flujo de control y aumentan la probabilidad de errores de rama o colisiones de linea.",
        pattern: "Extraer sub-bloques cohesivos a subrobots invocados con execRocketBotDB.",
        solution: "Divide el bloque interno en un subrobot con contrato claro de variables.",
    },
    RuleGuide {
        id: "VAR_NO_USADA",
        title: "Variable declarada sin uso",
        severity: "baja",
        kind: "higiene",
        why: "Variables sin uso oscurecen el contrato real entre robots y pueden ocultar nombres mal escritos en expresiones.",
        pattern: "Mantener solo variables referenciadas por el robot o sus subrobots.",
        solution: "Elimina la variable sin uso o corrige la referencia si hubo un error de escritura.",
    },
    RuleGuide {
        id: "ROBOT_VACIO",
        title: "Robot sin comandos",
        severity: "media",
        kind: "higiene",
        why: "Un robot vacio añade ruido al proyecto y puede provocar falsos exitos si es invocado como subrobot.",
        pattern: "Eliminar robots residuales o inicializarlos con su flujo minimo protegido.",
        solution: "Confirma si es residual para eliminarlo o completa su implementacion.",
    },
    RuleGuide {
        id: "ROBOT_HUERFANO",
        title: "Robot sin invocadores",
        severity: "baja",
        kind: "higiene",
        why: "Ningun otro robot lo llama y no es main; puede ser un punto de entrada secundario sin documentar o codigo muerto.",
        pattern: "Documentar en profile.description si es punto de entrada independiente o retirar si es obsoleto.",
        solution: "Documenta su rol como entrada directa o retiralo si ya no se utiliza.",
    },
];

pub fn all_guides() -> BTreeMap<String, RuleGuide> {
    let mut map = BTreeMap::new();
    for guide in GUIDES {
        map.insert(guide.id.to_string(), guide.clone());
    }
    map
}

pub fn guide_for(id: &str) -> RuleGuide {
    GUIDES
        .iter()
        .find(|g| g.id == id)
        .cloned()
        .unwrap_or(RuleGuide {
            id: "GENERICO",
            title: "Hallazgo de analisis",
            severity: "media",
            kind: "higiene",
            why: "Hallazgo detectado por las reglas de analisis estatico del flujo.",
            pattern: "Revisar el nodo afectado y validar manejo de errores.",
            solution: "Inspecciona el comando y aplica el parche minimo con rb_plan_patch.",
        })
}
