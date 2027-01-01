#!/usr/bin/env bash
# A real Magento on the demo store's database, for tests/graphql-magento.test.js: Magento Open Source from
# its public code, the database already loaded, search indexed, GraphQL at http://127.0.0.1:$MAGENTO_PORT/graphql.
#
#   DB_HOST DB_PORT DB_USER DB_PASSWORD DB_NAME   the loaded database (it is upgraded in place)
#   SEARCH_HOST SEARCH_PORT                       OpenSearch
#   MAGENTO_DIR                                   where the code goes
#   MAGENTO_VERSION                               the version of the demo store's database, 2.4.9
set -euo pipefail
: "${DB_HOST:=127.0.0.1}" "${DB_PORT:=3306}" "${DB_USER:=magento}" "${DB_PASSWORD:=magento}" "${DB_NAME:?}"
: "${SEARCH_HOST:=127.0.0.1}" "${SEARCH_PORT:=9200}" "${MAGENTO_DIR:?}" "${MAGENTO_VERSION:=2.4.9}" "${MAGENTO_PORT:=8080}"

if [ ! -f "$MAGENTO_DIR/bin/magento" ]; then
  git clone --quiet --depth 1 --branch "$MAGENTO_VERSION" https://github.com/magento/magento2 "$MAGENTO_DIR"
fi
cd "$MAGENTO_DIR"
[ -f vendor/autoload.php ] || composer install --no-dev --no-interaction --no-progress --quiet

# Without the file of an image Magento gives a placeholder in its place: an empty picture for every image.
mysql=(mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "-p$DB_PASSWORD" "$DB_NAME" -N ${MYSQL_OPTIONS:-})
pixel=/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=
"${mysql[@]}" -e "SELECT DISTINCT value FROM catalog_product_entity_media_gallery WHERE media_type = 'image'" 2>/dev/null | while read -r image; do
  mkdir -p "pub/media/catalog/product$(dirname "$image")"
  echo "$pixel" | base64 -d > "pub/media/catalog/product$image"
done

php bin/magento setup:install --no-interaction \
  --db-host="$DB_HOST:$DB_PORT" --db-name="$DB_NAME" --db-user="$DB_USER" --db-password="$DB_PASSWORD" \
  --base-url="http://127.0.0.1:$MAGENTO_PORT/" --backend-frontname=admin --use-rewrites=1 \
  --search-engine=opensearch --opensearch-host="$SEARCH_HOST" --opensearch-port="$SEARCH_PORT" \
  --session-save=files > install.log 2>&1 || { tail -40 install.log; exit 1; }
php bin/magento config:set --lock-env web/unsecure/base_url "http://127.0.0.1:$MAGENTO_PORT/" > /dev/null
php bin/magento indexer:reindex
php bin/magento cache:flush > /dev/null
