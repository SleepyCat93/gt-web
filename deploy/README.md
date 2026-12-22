# Despliegue (fuente de verdad en git)

La pila de producción y la pasarela viven en el servidor (`luigi`,
`/opt/docker/cattrainer-prod`, `/opt/docker/gt-web-dev`,
`/opt/docker/gt-public-dev`), pero **esta carpeta es la fuente de verdad**:
todo lo versionado aquí es lo que debe haber en el servidor. Si el servidor
y git difieren, git manda (y se corrige el servidor copiando de aquí).

## Estructura

| Carpeta | Qué es | En el servidor |
|---|---|---|
| `gateway/` | Pasarela pública única: `nginx.conf.template`, `web-headers.conf`, `compose.yaml` (pruebas), `deny/`, `geo/` | Copiada a `/opt/docker/cattrainer-prod/gateway/` y a `/opt/docker/gt-public-dev/` |
| `prod/` | Pila de producción `ctprod` (`compose.yaml`, plantillas `.env.example`) | `/opt/docker/cattrainer-prod/` |
| `dev/gt-web-dev/` | Web de pruebas (piloto `:3205`) | `/opt/docker/gt-web-dev/` |
| `../scripts/deploy/` | `desplegar-piloto.sh` y `desplegar-produccion.sh` | `~/bin/` (con las variables por defecto de luigi) |

## Lo que NO está en git (a propósito)

- **Secretos**: `.env` reales, `config/prod.env` (85 variables: `SECRET_KEY`,
  claves JWT, contraseñas, `GT_APP_KEY`…), `~/.config/cattrainer-avisos`.
  Solo hay `*.env.example` con nombres y valores de ejemplo.
- **Archivos generados**: `gateway/geo/allowed.conf` (431 KB desde DB-IP),
  `gateway/deny/denied.conf`, `state.tsv`, `*.bak-*`.
- **`config/nginx.conf` de producción**: es el nginx de wger (upstream
  `web:8000`, `/wger/media/`), no el de gt-web. Pertenece al repo de wger.
- **`config/redis.conf`**: descargable de redis.io; solo `bind *` y
  `protected-mode no` están tocados.
- **Scripts de backup y vigilancia** (`backup-*.sh`, `vigilar-*.sh`,
  `cambio-produccion.sh`…): operación del servidor, no de la app.

## Cómo desplegar desde git

```bash
# Pasarela: copiar deploy/gateway/ a /opt/docker/cattrainer-prod/gateway/
# (o a /opt/docker/gt-public-dev/) y reiniciar solo el servicio gateway.
# En producción el compose de repo apunta a ../gateway/; en el servidor se
# copia la carpeta dentro de cattrainer-prod/ y el compose local usa ./gateway/.
# Scripts: copiar scripts/deploy/*.sh a ~/bin/ (o exportar GT_* para otra ruta).
# update-deny.sh / update-geo.sh: GT_COMPOSE_FILE=../../compose.yaml en el
# servidor; por defecto ../compose.yaml (layout de este repo).
```

## Licencia

El proyecto es **AGPL-3.0** (`LICENSE`). Eso permite copiar y redistribuir
el código (con atribución y ofreciendo el código fuente), y obliga a quien
lo sirva por red a ofrecer el código de la versión servida (art. 13).
No se puede impedir legalmente que alguien copie el código; la protección
real es: no publicar secretos, no publicar datos reales, y mantener el
código fuente público y al día para que cualquier copia sea atribuible.
