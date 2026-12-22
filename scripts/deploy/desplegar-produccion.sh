#!/bin/bash
# Promueve a PRODUCCIÓN una imagen ya probada en pruebas (no compila nada).
#   copia de la BD -> etiqueta prod-<sha> -> cambia .env -> arranca -> comprueba -> si falla, vuelve atrás.
# Uso: desplegar-produccion.sh web|servidor <sha>      (la imagen de pruebas pilot-<sha> debe existir)
# Las rutas se pueden sobrescribir con variables de entorno (GT_PROD_DIR,
# GT_BACKUP_PROD, GT_DEPLOY_LOG, GT_NTFY_CONFIG); por defecto son las de luigi.
set -euo pipefail
[ -f "${GT_NTFY_CONFIG:-$HOME/.config/cattrainer-avisos}" ] && source "$GT_NTFY_CONFIG" || true
P="${GT_PROD_DIR:-/opt/docker/cattrainer-prod}"; LOG="${GT_DEPLOY_LOG:-/mnt/storage/backups-cattrainer/despliegues.log}"
case "${1:-}" in
  web)      IMG=local/gt-web; VAR=GTWEB_IMAGE; SVCS="gtweb" ;;
  servidor) IMG=wger-gt;      VAR=WGER_IMAGE;  SVCS="web celery_worker celery_beat" ;;
  *) echo "uso: $0 web|servidor <sha>"; exit 2 ;;
esac
SHA=${2:?falta el sha}
docker image inspect "$IMG:pilot-$SHA" >/dev/null 2>&1 || { echo "No existe $IMG:pilot-$SHA (desplíegala antes en pruebas)"; exit 1; }
PREV=$(grep "^$VAR=" $P/.env | cut -d= -f2)
echo "1/4 Copia de la BD de producción"; "${GT_BACKUP_PROD:-$HOME/bin/backup-cattrainer-prod.sh}" completa
echo "2/4 $PREV -> $IMG:prod-$SHA"; docker tag "$IMG:pilot-$SHA" "$IMG:prod-$SHA"
sed -i "s#^$VAR=.*#$VAR=$IMG:prod-$SHA#" $P/.env
echo "3/4 Arranco"; (cd $P && docker compose up -d $SVCS >/dev/null 2>&1)
# El nginx de wger resuelve "web" solo al arrancar: si web cambia de IP daría 502 hasta recargarlo
recarga() { docker exec ctprod-nginx-1 nginx -s reload >/dev/null 2>&1 || true; }
recarga
echo "4/4 Compruebo"; ok=0
for i in $(seq 1 36); do
  recarga
  a=$(curl -s -m 10 -o /dev/null -w "%{http_code}" http://127.0.0.1:3304/api/v2/ || true)
  w=$(curl -s -m 10 -o /dev/null -w "%{http_code}" https://luigi.tailddf2b1.ts.net:10000/privacidad || true)
  [ "$a" = 200 ] && [ "$w" = 200 ] && { ok=1; break; }; sleep 5
done
if [ $ok = 1 ]; then
  echo "$(date -Is) $1 $SHA OK (anterior: $PREV)" >> $LOG; echo "Desplegado en producción: $1 $SHA"
else
  echo "Falla la comprobación: vuelvo a $PREV"; sed -i "s#^$VAR=.*#$VAR=$PREV#" $P/.env
  (cd $P && docker compose up -d $SVCS >/dev/null 2>&1); sleep 5; recarga
  echo "$(date -Is) $1 $SHA FALLO, vuelto a $PREV" >> $LOG
  [ -n "${NTFY_TOPIC:-}" ] && curl -s -m 15 -H "Priority: high" -H "Title: CatTrainer producción" -d "Despliegue de $1 $SHA fallido; se volvió a $PREV" "https://ntfy.sh/$NTFY_TOPIC" >/dev/null
  exit 1
fi
