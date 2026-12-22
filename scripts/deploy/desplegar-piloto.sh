#!/bin/bash
# Despliega una versión en PRUEBAS (desde el 05/12 el piloto :10000 es producción: desplegar-produccion.sh) con red de seguridad:
#   copia de la base de datos -> etiqueta la imagen actual -> construye -> arranca -> comprueba -> si falla, vuelve atrás.
# Uso: desplegar-piloto.sh web | servidor
# Las rutas se pueden sobrescribir con variables de entorno (GT_WEB_SRC,
# GT_WGER_SRC, GT_PILOT_STACK, GT_WGER_DEV_STACK, GT_BACKUP_WGER_DEV,
# GT_DEPLOY_LOG, GT_NTFY_CONFIG); por defecto son las de luigi.
set -euo pipefail
[ -f "${GT_NTFY_CONFIG:-$HOME/.config/cattrainer-avisos}" ] && source "$GT_NTFY_CONFIG" || true
LOG="${GT_DEPLOY_LOG:-/mnt/storage/backups-wger/despliegues.log}"
case "${1:-}" in
  web)      SRC="${GT_WEB_SRC:-$HOME/src/gt-web}"; BRANCH=main;    IMG=local/gt-web; STACK="${GT_PILOT_STACK:-/opt/docker/gt-web-dev}";
            BUILD() { (cd $STACK && docker compose build -q --build-arg GIT_COMMIT=$(git -C $SRC rev-parse HEAD)); }; UP() { (cd $STACK && docker compose up -d); } ;;
  servidor) SRC="${GT_WGER_SRC:-$HOME/src/wger}";   BRANCH=gt/main; IMG=wger-gt;      STACK="${GT_WGER_DEV_STACK:-/opt/docker/wger-dev}";
            BUILD() { (cd $SRC && docker build -q -f extras/docker/gt/Dockerfile --build-arg SOURCE_COMMIT=$(git rev-parse HEAD) --build-arg APT_REFRESH=$(date +%F) -t $IMG:dev . >/dev/null); }; UP() { (cd $STACK && docker compose up -d); } ;;
  *) echo "uso: $0 web|servidor"; exit 2 ;;
esac
cd $SRC
git fetch -q origin $BRANCH 2>/dev/null || true
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "Hay cambios sin confirmar en $SRC: no despliego"; exit 1; }
SHA=$(git rev-parse --short HEAD)
echo "1/5 Copia de la base de datos"; "${GT_BACKUP_WGER_DEV:-$HOME/bin/backup-wger-dev.sh}"
PREV="pilot-prev-$(date +%Y%m%d-%H%M)"
echo "2/5 Guardo la imagen actual como $IMG:$PREV"; docker tag $IMG:dev $IMG:$PREV
echo "3/5 Construyo $SHA"; BUILD; docker tag $IMG:dev $IMG:pilot-$SHA
echo "4/5 Arranco"; UP >/dev/null 2>&1
echo "5/5 Compruebo"; ok=0
for i in $(seq 1 24); do
  a=$(curl -s -m 10 -o /dev/null -w "%{http_code}" http://127.0.0.1:3204/api/v2/ || true)
  w=$(curl -s -m 10 -o /dev/null -w "%{http_code}" http://127.0.0.1:3205/privacidad || true)
  [ "$a" = 200 ] && [ "$w" = 200 ] && { ok=1; break; }; sleep 5
done
if [ $ok = 1 ]; then
  echo "$(date -Is) $1 $SHA OK (anterior: $IMG:$PREV)" >> $LOG; echo "Desplegado $1 $SHA"
else
  echo "Falla la comprobación: vuelvo a $IMG:$PREV"; docker tag $IMG:$PREV $IMG:dev; UP >/dev/null 2>&1
  echo "$(date -Is) $1 $SHA FALLO, vuelto a $PREV" >> $LOG
  [ -n "${NTFY_TOPIC:-}" ] && curl -s -m 15 -H "Priority: high" -H "Title: CatTrainer piloto" -d "Despliegue de $1 $SHA fallido; se volvió a la versión anterior" "https://ntfy.sh/$NTFY_TOPIC" >/dev/null
  exit 1
fi
# Deja solo las 3 últimas imágenes anteriores de cada tipo
docker images --format "{{.CreatedAt}}	{{.Repository}}:{{.Tag}}" $IMG | grep -E ":(pilot-prev|prev)-" | sort -r | tail -n +4 | cut -f2 | xargs -r docker rmi >/dev/null 2>&1 || true
