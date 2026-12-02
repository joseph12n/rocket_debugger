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

const fn entry(
    id: &'static str,
    title: &'static str,
    severity: &'static str,
    kind: &'static str,
    why: &'static str,
    pattern: &'static str,
    solution: &'static str,
) -> RuleGuide {
    RuleGuide {
        id,
        title,
        severity,
        kind,
        why,
        pattern,
        solution,
    }
}

const GUIDES: &[RuleGuide] = &[
    entry(
        "LINEA_COLISION",
        "Lineas duplicadas en el flujo",
        "alta",
        "accionable",
        "Dos o mas nodos comparten la misma etiqueta de linea (por ejemplo entre try y catch). Direccionar cambios o diagnosticos por linea puede afectar el nodo equivocado.",
        "Direccionar siempre por UUID de nodo (id) y renumerar el arbol antes de editar por linea.",
        "Usa el id de nodo para cualquier parche y ejecuta renumber-tree para restaurar numeracion unica.",
    ),
    entry(
        "CATCH_VACIO",
        "Try/Catch con rama catch vacia",
        "alta",
        "accionable",
        "Cuando falla un comando dentro del try y la rama else/catch esta vacia, la excepcion se traga en silencio sin registro ni recuperacion.",
        "[1] trycatch\n  |- [1.1] operacion externa\n  +- catch\n       +- [1.2] log_message [error] \"Error: {error}\"",
        "Agrega log_message en el catch registrando {error} y la accion de limpieza o detencion controlada.",
    ),
    entry(
        "TRY_VACIO",
        "Bloque Try sin comandos",
        "alta",
        "accionable",
        "Un bloque trycatch sin hijos en el try no protege ninguna operacion y ensucia la estructura del flujo.",
        "[1] trycatch\n  |- [1.1] comandos que pueden fallar\n  +- catch\n       +- [1.2] log_message [error] \"{error}\"",
        "Mueve dentro del try los comandos que deben quedar protegidos o elimina el bloque vacio.",
    ),
    entry(
        "CATCH_SIN_LOG",
        "Catch sin registro de error",
        "media",
        "accionable",
        "El bloque catch ejecuta acciones pero no deja evidencia en logs (log_message ni archivo), lo que dificulta rastrear fallos en produccion.",
        "[1] trycatch\n  |- [1.1] operacion principal\n  +- catch\n       |- [1.2] log_message [error] \"Fallo en paso: {error}\"\n       +- [1.3] limpieza o stop_all",
        "Inserta log_message al inicio del catch indicando el paso afectado y la variable {error}.",
    ),
    entry(
        "SUBROBOT_INEXISTENTE",
        "Llamada a subrobot inexistente",
        "alta",
        "accionable",
        "execRocketBotDB busca el nombre exacto en la tabla bots del .db activo. Si no existe o difiere en escritura, el robot falla al llegar a esta linea.",
        "[1] trycatch\n  |- [1.1] execRocketBotDB \"subrobot_existente\"\n  +- catch\n       +- [1.2] log_message [error] \"Fallo subrobot: {error}\"",
        "Corrige el nombre en execRocketBotDB o crea el subrobot faltante antes de ejecutar.",
    ),
    entry(
        "SECRETO_LITERAL",
        "Credencial o secreto escrito literalmente",
        "alta",
        "accionable",
        "Guardar passwords, tokens o API keys en texto plano en variables o parametros expone credenciales al compartir el .db y rompe la portabilidad entre ambientes.",
        "Variable {api_key}: defaultValue = \"\"\n[1] Cargar credencial desde entorno / archivo externo / gestor\n[2] Consumir {api_key} en memoria",
        "Vacia el valor literal de la variable o comando y carga la credencial desde entorno o configuracion segura.",
    ),
    entry(
        "RUTA_MIGRADA",
        "Ruta declarada no existe en este equipo",
        "alta",
        "accionable",
        "Una ruta declarada en variables o parametros apunta a una carpeta de otro equipo que no existe localmente, provocando fallos al leer o guardar archivos.",
        "Variable {base_dir} = \"%base_path%\" o ruta local equivalente verificada",
        "Remapea la carpeta faltante a la ruta local equivalente y aplica el cambio con rb_plan_patch.",
    ),
    entry(
        "RUTA_ABSOLUTA",
        "Ruta absoluta dependiente de maquina",
        "media",
        "accionable",
        "Las rutas con letra de unidad fija (C:\\ o D:\\) se rompen al mover el bot a otro usuario, servidor o VM.",
        "Usar {base_path} o variables de configuracion externas para construir rutas relativas.",
        "Sustituye la ruta absoluta literal por una variable de configuracion o %base_path%.",
    ),
    entry(
        "COMANDO_RIESGOSO",
        "Comando externo sin manejo de error",
        "media",
        "accionable",
        "Comandos de web, Excel, correo, DB o archivos fallan ante red lenta, bloqueos o cambios de UI. Sin trycatch ni on-error cortan la corrida sin cerrar recursos.",
        "[1] trycatch\n  |- [1.1] openbrowser / readxlsx / sendmail / connectdb\n  +- catch\n       |- [1.2] log_message [error] \"{error}\"\n       +- [1.3] cerrar recursos (killdriver / close)",
        "Envuelve la secuencia externa dentro de un trycatch con log y cierre de recursos en el catch.",
    ),
    entry(
        "MODULO_NO_DECLARADO",
        "Modulo usado no declarado en project.modules",
        "media",
        "accionable",
        "El flujo ejecuta comandos de un modulo externo que no figura en project.modules, por lo que al migrar el proyecto puede faltar esa dependencia.",
        "project.modules incluye cada modulo utilizado con su version instalada.",
        "Agrega el modulo a project.modules mediante add-module o reabre y guarda el robot en Studio.",
    ),
    entry(
        "ESPERA_FIJA",
        "Espera fija prolongada",
        "baja",
        "higiene",
        "Un wait >= 10s o time.sleep ralentiza cada iteracion y sigue fallando si la aplicacion externa tarda mas de lo previsto.",
        "[1] waitforobject (selector, timeout=15s)\n[2] evaluateIf {res} == True",
        "Reemplaza la espera fija por waitforobject o una espera activa sobre una condicion verificable.",
    ),
    entry(
        "BLOQUE_PYTHON",
        "Bloque Python extenso embebido",
        "baja",
        "higiene",
        "Scripts Python largos dentro de execScriptPython dificultan depurar lineas, revisar diffs y probar la logica de forma aislada.",
        "Extraer funciones a modulo .py externo e invocarlas desde execScriptPython asignando SetVar.",
        "Extrae la logica compleja a un script externo versionado o dividela en pasos cortos.",
    ),
    entry(
        "SIN_TRY",
        "Robot sin bloque Try/Catch",
        "media",
        "higiene",
        "Sin ningun trycatch, cualquier excepcion detiene el robot abruptamente sin registrar contexto ni limpiar sesiones abiertas.",
        "[1] trycatch\n  |- [1.1..1.N] flujo principal\n  +- catch\n       +- [1.N+1] log_message [error] \"{error}\"",
        "Envuelve el bloque principal del robot en un trycatch con registro de error en el catch.",
    ),
    entry(
        "IF_SIN_ELSE",
        "Condicional If sin rama else",
        "baja",
        "higiene",
        "Cuando la condicion no se cumple no existe una ruta explicita ni aviso en log, dificultando confirmar por que se omitio el bloque.",
        "[1] evaluateIf {condicion}\n  |- [1.1] ruta positiva\n  +- else\n       +- [1.2] log_message [warning] \"Condicion no cumplida\"",
        "Agrega rama else con manejo o log si el camino alternativo es relevante.",
    ),
    entry(
        "ANIDAMIENTO",
        "Anidamiento profundo en el arbol",
        "media",
        "higiene",
        "Niveles de anidamiento >= 4 complican seguir el flujo de control y aumentan la probabilidad de errores de rama o colisiones de linea.",
        "Extraer sub-bloques cohesivos a subrobots invocados con execRocketBotDB.",
        "Divide el bloque interno en un subrobot con contrato claro de variables.",
    ),
    entry(
        "VAR_NO_USADA",
        "Variable declarada sin uso",
        "baja",
        "higiene",
        "Variables sin uso oscurecen el contrato real entre robots y pueden ocultar nombres mal escritos en expresiones.",
        "Mantener solo variables referenciadas por el robot o sus subrobots.",
        "Elimina la variable sin uso o corrige la referencia si hubo un error de escritura.",
    ),
    entry(
        "ROBOT_VACIO",
        "Robot sin comandos",
        "media",
        "higiene",
        "Un robot vacio añade ruido al proyecto y puede provocar falsos exitos si es invocado como subrobot.",
        "Eliminar robots residuales o inicializarlos con su flujo minimo protegido.",
        "Confirma si es residual para eliminarlo o completa su implementacion.",
    ),
    entry(
        "ROBOT_HUERFANO",
        "Robot sin invocadores",
        "baja",
        "higiene",
        "Ningun otro robot lo llama y no es main; puede ser un punto de entrada secundario sin documentar o codigo muerto.",
        "Documentar en profile.description si es punto de entrada independiente o retirar si es obsoleto.",
        "Documenta su rol como entrada directa o retiralo si ya no se utiliza.",
    ),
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
        .unwrap_or_else(|| {
            entry(
                "GENERICO",
                "Hallazgo de analisis",
                "media",
                "higiene",
                "Hallazgo detectado por las reglas de analisis estatico del flujo.",
                "Revisar el nodo afectado y validar manejo de errores.",
                "Inspecciona el comando y aplica el parche minimo con rb_plan_patch.",
            )
        })
}
