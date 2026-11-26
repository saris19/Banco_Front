# Banco de Proyectos de Grado — Interfaz web (front)

Interfaz web del banco de temas de grado: explorar y publicar temas, verificar si una idea ya existe, postularse, revisar postulaciones y hacer seguimiento de los hitos de avance con el asesor.

La API está en otro repositorio: **[Banco_back](https://github.com/saris19/Banco_back)**.

**Tecnología:** HTML, CSS y JavaScript sin frameworks ni paso de compilación (módulos ES nativos).

**Idioma:** el código está en inglés. Todos los textos visibles están en español en un solo archivo, [`locales/es.js`](locales/es.js), y se usan con la función `t("seccion.clave")` de [`i18n.js`](i18n.js). La API responde errores con un código (`topic_unavailable`, `due_date_in_past`…) que se traduce con `errors.<código>`.

---

## 1. Estructura

```
index.html        # Punto de entrada
app.js            # Router por hash, vistas y cliente de la API
i18n.js           # Función t() de traducción
locales/es.js     # Todos los textos de la interfaz
icons.js          # Iconos funcionales en SVG (menú, cerrar)
styles.css        # Estilos: tipografía serif, un color de acento, modo claro y oscuro
vercel.json       # Despliegue en Vercel y reenvío de /api/* hacia la API en Render
```

### Vistas por rol

| Rol | Vistas |
|---|---|
| Estudiante | Inicio, Explorar temas, Verificar idea, Recomendaciones (IA), Mis postulaciones, Mi trabajo de grado (hitos y entregas) |
| Profesor | Inicio, Explorar temas, Verificar idea, Mis temas / Publicar, Postulaciones, Mis asesorados (hitos, revisión, plan y borrador con IA) |
| Coordinación | Inicio, Explorar temas, Postulaciones, Seguimiento de todos los trabajos, Usuarios |

## 2. Cómo ejecutarlo en local

La interfaz llama a la API con rutas relativas (`/api/...`), así que en local la forma más simple es que la API la sirva desde su mismo puerto:

```bash
# En la carpeta del back (Banco_back), con su entorno activo:
FRONTEND_DIR=../Banco_Front uvicorn app.main:app --reload
```

Abre **http://localhost:8000** y entra con cualquier cuenta de demostración (contraseña **`demo1234`**), por ejemplo `juan.erazo@demo.edu.co` (estudiante con hitos) o `andres.munoz@demo.edu.co` (asesor).

## 3. Despliegue en Vercel

1. En https://vercel.com → **Add New → Project** → importa este repositorio.
2. **Framework Preset:** `Other`. Deja vacíos Build Command y Output Directory.
3. **Deploy.**

`vercel.json` reenvía `/api/*`, `/docs` y `/openapi.json` a la API en Render. Así el navegador ve un solo dominio, la cookie de sesión funciona y no hace falta configurar CORS.

> Si tu servicio de Render tiene otra URL, reemplaza `https://banco-proyectos-grado-api.onrender.com` en `vercel.json` y sube el cambio.

Mientras el servidor gratuito de Render despierta (hasta un minuto), la interfaz muestra "Despertando el servidor…".
