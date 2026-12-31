// The queries of the comparison: fields that plain Magento has, so it runs against any shop.
// With FLUX_GRAPHQL_DIR the queries of that Flux project are used in their place (see run.js).
const PRICE = 'price_range { minimum_price { regular_price { value currency } final_price { value currency } } maximum_price { regular_price { value currency } final_price { value currency } } } price_tiers { quantity final_price { value currency } discount { amount_off percent_off } }';
const CARD = `__typename uid sku name url_key url_suffix stock_status rating_summary review_count small_image { url label } ${PRICE}`;
const PRODUCT = `${CARD} meta_title meta_description meta_keyword short_description { html } media_gallery { url label position disabled } categories { uid name url_path }
  ... on ConfigurableProduct { configurable_options { attribute_code label values { uid label } } variants { product { sku stock_status ${PRICE} } attributes { code uid } } }
  ... on BundleProduct { dynamic_price dynamic_sku price_view ship_bundle_items items { uid title required type position options { uid label quantity position is_default can_change_quantity product { sku ${PRICE} } } } }
  ... on GroupedProduct { items { product { sku stock_status ${PRICE} } } }`;

module.exports = {
  route: `query route($url: String!) { route(url: $url) { __typename relative_url redirect_code type ... on ProductInterface { sku } ... on CategoryTree { uid } ... on CmsPage { identifier } } }`,
  product: `query product($filters: ProductAttributeFilterInput) { products(filter: $filters) { total_count items { ${PRODUCT} } } }`,
  linked: `query linked($filters: ProductAttributeFilterInput) { products(filter: $filters) { items { sku related_products { ${CARD} } upsell_products { ${CARD} } crosssell_products { ${CARD} } } } }`,
  list: `query list($search: String, $filters: ProductAttributeFilterInput, $pageSize: Int, $currentPage: Int, $sort: ProductAttributeSortInput) { products(search: $search, filter: $filters, pageSize: $pageSize, currentPage: $currentPage, sort: $sort) { total_count page_info { current_page page_size total_pages } items { ${CARD} } aggregations { attribute_code label count position options { label value count } } sort_fields { default options { label value } } } }`,
  categories: 'query categories($filters: CategoryFilterInput) { categoryList(filters: $filters) { uid name url_path url_suffix url_key display_mode is_anchor meta_title meta_description image breadcrumbs { category_uid category_name category_url_path } children_count children { uid } } }',
  stores: '{ availableStores { store_code store_name is_default_store store_group_code is_default_store_group locale base_currency_code default_display_currency_code } currency { base_currency_code base_currency_symbol default_display_currency_code default_display_currency_symbol available_currency_codes exchange_rates { currency_to rate } } }',
  page: 'query page($identifier: String) { cmsPage(identifier: $identifier) { identifier url_key title content_heading page_layout meta_title meta_description meta_keywords } }',
};
