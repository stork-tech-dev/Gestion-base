Convenciones de Gestion-base.
- Cada página usa `Depends(requiere_pagina(ITEM))`, con el ítem definido una vez y compartido por sidebar, hub y página. `resolver_permiso` solo sirve para ocultar.
- Los valores del servidor pasan a Alpine solo con `|js` y solo en atributos.
- `x-html` solo con markup armado en JS y datos pasados por `escaparHtml` o `estadoHtml`; preferir `x-text`.
- Las escrituras van solo con `pedir()`. Un formulario HTMX exige antes un control de Origin/Referer.
- Un formulario que carga datos dependientes bloquea el envío hasta que carguen y manda la escritura dependiente solo si cambió.
- Los listados usan `ultimaRespuesta()`, `erroresDeCampos()` y `confirmar()`.
- La lógica de estado no trivial en JS se extrae y se prueba con `node --test`.
