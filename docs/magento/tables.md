# Every table, by name

Made from the schema files (`etc/db_schema.xml`) of Adobe Commerce 2.4.8 with Multi Source Inventory, and of
Adobe Commerce 2.4.7 with B2B. 475 tables, and 8 the framework makes at install (at the end). "Both": the module is part of Magento Open Source too (by Composer's
list of its packages). Left out: the work tables of indexers (`*_idx`, `*_tmp`, `*_replica`).
Not in any schema file, because Magento makes them as it runs: `catalog_category_product_index_store<N>`,
`inventory_stock_<id>`, `sequence_<document>_<store_id>`, the changelog tables `<indexer>_cl`, and
`catalog_product_flat_<N>`. A shop's own modules and extensions add more.

"Module" is the one that defines the table; others may add columns.

| Table | Module | Edition | Described in |
|---|---|---|---|
| `admin_adobe_ims_webapi` | admin-adobe-ims | both | [admin-and-content.md](admin-and-content.md) |
| `admin_analytics_usage_version_log` | admin-analytics | both | [admin-and-content.md](admin-and-content.md) |
| `admin_passwords` | user | both | [admin-and-content.md](admin-and-content.md) |
| `admin_system_messages` | admin-notification | both | [admin-and-content.md](admin-and-content.md) |
| `admin_ui_sdk_custom_fees` | admin-ui-sdk-custom-fees | Adobe Commerce | [admin-and-content.md](admin-and-content.md) |
| `admin_ui_sdk_logs` | commerce-backend-uix | Adobe Commerce | [admin-and-content.md](admin-and-content.md) |
| `admin_ui_sdk_mass_actions` | commerce-backend-uix | Adobe Commerce | [admin-and-content.md](admin-and-content.md) |
| `admin_ui_sdk_mass_actions_failed_request` | commerce-backend-uix | Adobe Commerce | [admin-and-content.md](admin-and-content.md) |
| `admin_user` | user | both | [admin-and-content.md](admin-and-content.md) |
| `admin_user_expiration` | security | both | [admin-and-content.md](admin-and-content.md) |
| `admin_user_session` | security | both | [admin-and-content.md](admin-and-content.md) |
| `adminnotification_inbox` | admin-notification | both | [admin-and-content.md](admin-and-content.md) |
| `adobe_stock_asset` | adobe-stock-asset | both | [admin-and-content.md](admin-and-content.md) |
| `adobe_stock_category` | adobe-stock-asset | both | [admin-and-content.md](admin-and-content.md) |
| `adobe_stock_creator` | adobe-stock-asset | both | [admin-and-content.md](admin-and-content.md) |
| `adobe_user_profile` | adobe-ims | both | [admin-and-content.md](admin-and-content.md) |
| `authorization_role` | authorization | both | [admin-and-content.md](admin-and-content.md) |
| `authorization_rule` | authorization | both | [admin-and-content.md](admin-and-content.md) |
| `captcha_log` | captcha | both | [admin-and-content.md](admin-and-content.md) |
| `catalog_category_entity` | catalog | both | [categories.md](categories.md) |
| `catalog_category_entity_datetime` | catalog | both | [eav.md](eav.md) |
| `catalog_category_entity_decimal` | catalog | both | [eav.md](eav.md) |
| `catalog_category_entity_int` | catalog | both | [eav.md](eav.md) |
| `catalog_category_entity_text` | catalog | both | [eav.md](eav.md) |
| `catalog_category_entity_varchar` | catalog | both | [eav.md](eav.md) |
| `catalog_category_product` | catalog | both | [categories.md](categories.md) |
| `catalog_category_product_index` | catalog | both | [categories.md](categories.md) |
| `catalog_compare_item` | catalog | both | [customer-lists.md](customer-lists.md) |
| `catalog_compare_list` | catalog | both | [customer-lists.md](customer-lists.md) |
| `catalog_eav_attribute` | catalog | both | [eav.md](eav.md) |
| `catalog_product_bundle_option` | bundle | both | [products.md](products.md) |
| `catalog_product_bundle_option_value` | bundle | both | [products.md](products.md) |
| `catalog_product_bundle_price_index` | bundle | both | [prices.md](prices.md) |
| `catalog_product_bundle_selection` | bundle | both | [products.md](products.md) |
| `catalog_product_bundle_selection_price` | bundle | both | [products.md](products.md) |
| `catalog_product_bundle_stock_index` | bundle | both | [products.md](products.md) |
| `catalog_product_entity` | catalog | both | [products.md](products.md) |
| `catalog_product_entity_datetime` | catalog | both | [eav.md](eav.md) |
| `catalog_product_entity_decimal` | catalog | both | [eav.md](eav.md) |
| `catalog_product_entity_gallery` | catalog | both | [eav.md](eav.md) |
| `catalog_product_entity_int` | catalog | both | [eav.md](eav.md) |
| `catalog_product_entity_media_gallery` | catalog | both | [products.md](products.md) |
| `catalog_product_entity_media_gallery_value` | catalog | both | [products.md](products.md) |
| `catalog_product_entity_media_gallery_value_to_entity` | catalog-staging | Adobe Commerce | [products.md](products.md) |
| `catalog_product_entity_media_gallery_value_video` | product-video | both | [products.md](products.md) |
| `catalog_product_entity_text` | catalog | both | [eav.md](eav.md) |
| `catalog_product_entity_tier_price` | catalog | both | [prices.md](prices.md) |
| `catalog_product_entity_varchar` | catalog | both | [eav.md](eav.md) |
| `catalog_product_frontend_action` | catalog | both | [customer-lists.md](customer-lists.md) |
| `catalog_product_index_eav` | catalog | both | [eav.md](eav.md) |
| `catalog_product_index_eav_decimal` | catalog | both | [eav.md](eav.md) |
| `catalog_product_index_price` | catalog | both | [prices.md](prices.md) |
| `catalog_product_index_tier_price` | catalog | both | [prices.md](prices.md) |
| `catalog_product_index_website` | catalog | both | [prices.md](prices.md) |
| `catalog_product_link` | catalog | both | [products.md](products.md) |
| `catalog_product_link_attribute` | catalog | both | [products.md](products.md) |
| `catalog_product_link_attribute_decimal` | catalog | both | [products.md](products.md) |
| `catalog_product_link_attribute_int` | catalog | both | [products.md](products.md) |
| `catalog_product_link_attribute_varchar` | catalog | both | [products.md](products.md) |
| `catalog_product_link_type` | catalog | both | [products.md](products.md) |
| `catalog_product_option` | catalog | both | [product-options.md](product-options.md) |
| `catalog_product_option_price` | catalog | both | [product-options.md](product-options.md) |
| `catalog_product_option_title` | catalog | both | [product-options.md](product-options.md) |
| `catalog_product_option_type_price` | catalog | both | [product-options.md](product-options.md) |
| `catalog_product_option_type_title` | catalog | both | [product-options.md](product-options.md) |
| `catalog_product_option_type_value` | catalog | both | [product-options.md](product-options.md) |
| `catalog_product_relation` | catalog | both | [products.md](products.md) |
| `catalog_product_super_attribute` | configurable-product | both | [products.md](products.md) |
| `catalog_product_super_attribute_label` | configurable-product | both | [products.md](products.md) |
| `catalog_product_super_link` | configurable-product | both | [products.md](products.md) |
| `catalog_product_website` | catalog | both | [products.md](products.md) |
| `catalog_url_rewrite_product_category` | catalog-url-rewrite | both | [urls.md](urls.md) |
| `cataloginventory_stock` | catalog-inventory | both | [inventory.md](inventory.md) |
| `cataloginventory_stock_item` | catalog-inventory | both | [inventory.md](inventory.md) |
| `cataloginventory_stock_status` | catalog-inventory | both | [inventory.md](inventory.md) |
| `catalogrule` | catalog-rule | both | [promotions.md](promotions.md) |
| `catalogrule_customer_group` | catalog-rule-staging | Adobe Commerce | [promotions.md](promotions.md) |
| `catalogrule_group_website` | catalog-rule | both | [promotions.md](promotions.md) |
| `catalogrule_product` | catalog-rule | both | [promotions.md](promotions.md) |
| `catalogrule_product_price` | catalog-rule | both | [promotions.md](promotions.md) |
| `catalogrule_website` | catalog-rule-staging | Adobe Commerce | [promotions.md](promotions.md) |
| `catalogsearch_recommendations` | advanced-search | both | [system-tables.md](system-tables.md) |
| `checkout_agreement` | checkout-agreements | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `checkout_agreement_store` | checkout-agreements | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `cms_block` | cms | both | [urls.md](urls.md) |
| `cms_block_store` | cms-staging | Adobe Commerce | [urls.md](urls.md) |
| `cms_page` | cms | both | [urls.md](urls.md) |
| `cms_page_store` | cms-staging | Adobe Commerce | [urls.md](urls.md) |
| `company` | company | B2B | [b2b.md](b2b.md) |
| `company_advanced_customer_entity` | company | B2B | [b2b.md](b2b.md) |
| `company_credit` | company-credit | B2B | [b2b.md](b2b.md) |
| `company_credit_history` | company-credit | B2B | [b2b.md](b2b.md) |
| `company_order_entity` | company | B2B | [b2b.md](b2b.md) |
| `company_payment` | company-payment | B2B | [b2b.md](b2b.md) |
| `company_permissions` | company | B2B | [b2b.md](b2b.md) |
| `company_quote_link` | company-quote | B2B | [b2b.md](b2b.md) |
| `company_relation` | company-relation | B2B | [b2b.md](b2b.md) |
| `company_roles` | company | B2B | [b2b.md](b2b.md) |
| `company_shipping` | company-shipping | B2B | [b2b.md](b2b.md) |
| `company_structure` | company | B2B | [b2b.md](b2b.md) |
| `company_team` | company | B2B | [b2b.md](b2b.md) |
| `company_user_roles` | company | B2B | [b2b.md](b2b.md) |
| `core_config_data` | config | both | [stores-and-config.md](stores-and-config.md) |
| `cron_schedule` | cron | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `customer_address_entity` | customer | both | [customers.md](customers.md) |
| `customer_address_entity_datetime` | customer | both | [customers.md](customers.md) |
| `customer_address_entity_decimal` | customer | both | [customers.md](customers.md) |
| `customer_address_entity_int` | customer | both | [customers.md](customers.md) |
| `customer_address_entity_text` | customer | both | [customers.md](customers.md) |
| `customer_address_entity_varchar` | customer | both | [customers.md](customers.md) |
| `customer_eav_attribute` | customer | both | [customers.md](customers.md) |
| `customer_eav_attribute_website` | customer | both | [admin-and-content.md](admin-and-content.md) |
| `customer_entity` | customer | both | [customers.md](customers.md) |
| `customer_entity_datetime` | customer | both | [customers.md](customers.md) |
| `customer_entity_decimal` | customer | both | [customers.md](customers.md) |
| `customer_entity_int` | customer | both | [customers.md](customers.md) |
| `customer_entity_text` | customer | both | [customers.md](customers.md) |
| `customer_entity_varchar` | customer | both | [customers.md](customers.md) |
| `customer_form_attribute` | customer | both | [admin-and-content.md](admin-and-content.md) |
| `customer_group` | customer | both | [customers.md](customers.md) |
| `customer_group_excluded_website` | customer | both | [customers.md](customers.md) |
| `customer_log` | customer | both | [customers.md](customers.md) |
| `customer_visitor` | customer | both | [customers.md](customers.md) |
| `data_exporter_uuid` | data-exporter | Adobe Commerce | [system-tables.md](system-tables.md) |
| `design_change` | theme | both | [admin-and-content.md](admin-and-content.md) |
| `directory_country` | directory | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `directory_country_format` | directory | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `directory_country_region` | directory | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `directory_country_region_name` | directory | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `directory_currency_rate` | directory | both | [prices.md](prices.md) |
| `downloadable_link` | downloadable | both | [product-options.md](product-options.md) |
| `downloadable_link_price` | downloadable | both | [product-options.md](product-options.md) |
| `downloadable_link_purchased` | downloadable | both | [product-options.md](product-options.md) |
| `downloadable_link_purchased_item` | downloadable | both | [product-options.md](product-options.md) |
| `downloadable_link_title` | downloadable | both | [product-options.md](product-options.md) |
| `downloadable_sample` | downloadable | both | [product-options.md](product-options.md) |
| `downloadable_sample_title` | downloadable | both | [product-options.md](product-options.md) |
| `eav_attribute` | eav | both | [eav.md](eav.md) |
| `eav_attribute_group` | eav | both | [admin-and-content.md](admin-and-content.md) |
| `eav_attribute_label` | eav | both | [eav.md](eav.md) |
| `eav_attribute_option` | eav | both | [eav.md](eav.md) |
| `eav_attribute_option_swatch` | swatches | both | [eav.md](eav.md) |
| `eav_attribute_option_value` | eav | both | [eav.md](eav.md) |
| `eav_attribute_set` | eav | both | [admin-and-content.md](admin-and-content.md) |
| `eav_entity` | eav | both | [eav.md](eav.md) |
| `eav_entity_attribute` | eav | both | [admin-and-content.md](admin-and-content.md) |
| `eav_entity_datetime` | eav | both | [eav.md](eav.md) |
| `eav_entity_decimal` | eav | both | [eav.md](eav.md) |
| `eav_entity_int` | eav | both | [eav.md](eav.md) |
| `eav_entity_store` | eav | both | [eav.md](eav.md) |
| `eav_entity_text` | eav | both | [eav.md](eav.md) |
| `eav_entity_type` | eav | both | [eav.md](eav.md) |
| `eav_entity_varchar` | eav | both | [eav.md](eav.md) |
| `eav_form_element` | eav | both | [eav.md](eav.md) |
| `eav_form_fieldset` | eav | both | [eav.md](eav.md) |
| `eav_form_fieldset_label` | eav | both | [eav.md](eav.md) |
| `eav_form_type` | eav | both | [eav.md](eav.md) |
| `eav_form_type_entity` | eav | both | [eav.md](eav.md) |
| `email_template` | email | both | [admin-and-content.md](admin-and-content.md) |
| `event_data` | adobe-commerce-events-client | Adobe Commerce | [system-tables.md](system-tables.md) |
| `event_provider` | adobe-commerce-events-client | Adobe Commerce | [system-tables.md](system-tables.md) |
| `gift_message` | gift-message | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `googleoptimizer_code` | google-optimizer | both | [system-tables.md](system-tables.md) |
| `import_history` | import-export | both | [admin-and-content.md](admin-and-content.md) |
| `importexport_importdata` | import-export | both | [admin-and-content.md](admin-and-content.md) |
| `indexer_state` | indexer | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `integration` | integration | both | [admin-and-content.md](admin-and-content.md) |
| `inventory_geoname` | inventory-distance-based-source-selection | both | [inventory.md](inventory.md) |
| `inventory_low_stock_notification_configuration` | inventory-low-quantity-notification | both | [inventory.md](inventory.md) |
| `inventory_order_notification` | inventory-in-store-pickup-sales | both | [inventory.md](inventory.md) |
| `inventory_pickup_location_order` | inventory-in-store-pickup-sales | both | [inventory.md](inventory.md) |
| `inventory_pickup_location_quote_address` | inventory-in-store-pickup-quote | both | [inventory.md](inventory.md) |
| `inventory_reservation` | inventory-reservations | both | [inventory.md](inventory.md) |
| `inventory_shipment_source` | inventory-shipping | both | [inventory.md](inventory.md) |
| `inventory_source` | inventory | both | [inventory.md](inventory.md) |
| `inventory_source_carrier_link` | inventory | both | [inventory.md](inventory.md) |
| `inventory_source_item` | inventory | both | [inventory.md](inventory.md) |
| `inventory_source_stock_link` | inventory | both | [inventory.md](inventory.md) |
| `inventory_stock` | inventory | both | [inventory.md](inventory.md) |
| `inventory_stock_sales_channel` | inventory-sales | both | [inventory.md](inventory.md) |
| `jwt_auth_revoked` | jwt-user-token | both | [customers.md](customers.md) |
| `layout_link` | widget | both | [admin-and-content.md](admin-and-content.md) |
| `layout_update` | widget | both | [admin-and-content.md](admin-and-content.md) |
| `login_as_customer` | login-as-customer | both | [admin-and-content.md](admin-and-content.md) |
| `login_as_customer_assistance_allowed` | login-as-customer-assistance | both | [admin-and-content.md](admin-and-content.md) |
| `magento_acknowledged_bulk` | asynchronous-operations | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `magento_banner` | banner | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_banner_catalogrule` | banner | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_banner_content` | banner | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_banner_customersegment` | banner-customer-segment | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_banner_salesrule` | banner | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_bulk` | asynchronous-operations | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `magento_catalogevent_event` | catalog-event | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_catalogevent_event_image` | catalog-event | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_catalogpermissions` | catalog-permissions | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_catalogpermissions_index` | catalog-permissions | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_catalogpermissions_index_product` | catalog-permissions | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_customerbalance` | customer-balance | Adobe Commerce | [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| `magento_customerbalance_history` | customer-balance | Adobe Commerce | [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| `magento_customercustomattributes_sales_flat_order` | customer-custom-attributes | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_customercustomattributes_sales_flat_order_address` | customer-custom-attributes | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_customercustomattributes_sales_flat_quote` | customer-custom-attributes | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_customercustomattributes_sales_flat_quote_address` | customer-custom-attributes | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_customersegment_customer` | customer-segment | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_customersegment_event` | customer-segment | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_customersegment_segment` | customer-segment | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_customersegment_website` | customer-segment | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftcard_amount` | gift-card | Adobe Commerce | [product-types.md](product-types.md) |
| `magento_giftcardaccount` | gift-card-account | Adobe Commerce | [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| `magento_giftcardaccount_history` | gift-card-account | Adobe Commerce | [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| `magento_giftcardaccount_pool` | gift-card-account | Adobe Commerce | [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| `magento_giftregistry_data` | gift-registry | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftregistry_entity` | gift-registry | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftregistry_item` | gift-registry | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftregistry_item_option` | gift-registry | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftregistry_label` | gift-registry | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftregistry_person` | gift-registry | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftregistry_type` | gift-registry | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftregistry_type_info` | gift-registry | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftwrapping` | gift-wrapping | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftwrapping_store_attributes` | gift-wrapping | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_giftwrapping_website` | gift-wrapping | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_invitation` | invitation | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_invitation_status_history` | invitation | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_invitation_track` | invitation | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_logging_event` | logging | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_logging_event_changes` | logging | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_login_as_customer_log` | login-as-customer-log | both | [adobe-commerce.md](adobe-commerce.md) |
| `magento_operation` | asynchronous-operations | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `magento_reminder_rule` | reminder | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_reminder_rule_coupon` | reminder | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_reminder_rule_log` | reminder | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_reminder_rule_website` | reminder | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_reminder_template` | reminder | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_reward` | reward | Adobe Commerce | [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| `magento_reward_history` | reward | Adobe Commerce | [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| `magento_reward_rate` | reward | Adobe Commerce | [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| `magento_reward_salesrule` | reward | Adobe Commerce | [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| `magento_rma` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_grid` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_item_eav_attribute` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_item_eav_attribute_website` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_item_entity` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_item_entity_datetime` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_item_entity_decimal` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_item_entity_int` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_item_entity_text` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_item_entity_varchar` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_item_form_attribute` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_shipping_label` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_rma_status_history` | rma | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_sales_creditmemo_grid_archive` | sales-archive | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_sales_invoice_grid_archive` | sales-archive | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_sales_order_grid_archive` | sales-archive | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_sales_shipment_grid_archive` | sales-archive | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_salesrule_filter` | advanced-sales-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_scheduled_operations` | scheduled-import-export | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule_customersegment` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule_index` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule_index_crosssell` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule_index_crosssell_product` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule_index_related` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule_index_related_product` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule_index_upsell` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule_index_upsell_product` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_targetrule_product` | target-rule | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_versionscms_hierarchy_lock` | versions-cms | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_versionscms_hierarchy_metadata` | versions-cms | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_versionscms_hierarchy_node` | versions-cms | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `magento_versionscms_increment` | versions-cms | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `media_content_asset` | media-content | both | [system-tables.md](system-tables.md) |
| `media_gallery_asset` | media-gallery | both | [admin-and-content.md](admin-and-content.md) |
| `media_gallery_asset_keyword` | media-gallery | both | [admin-and-content.md](admin-and-content.md) |
| `media_gallery_keyword` | media-gallery | both | [admin-and-content.md](admin-and-content.md) |
| `mview_state` | indexer | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `negotiable_quote` | negotiable-quote | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_comment` | negotiable-quote | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_comment_attachment` | negotiable-quote | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_company_config` | negotiable-quote | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_grid` | negotiable-quote | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_history` | negotiable-quote | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_item` | negotiable-quote | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_item_note` | negotiable-quote | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_purged_content` | negotiable-quote | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_template` | negotiable-quote-template | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_template_grid` | negotiable-quote-template | B2B | [b2b.md](b2b.md) |
| `negotiable_quote_template_reference_document_link` | negotiable-quote-template | B2B | [b2b.md](b2b.md) |
| `negotiable_template_generated_quote` | negotiable-quote-template | B2B | [b2b.md](b2b.md) |
| `newsletter_problem` | newsletter | both | [customer-lists.md](customer-lists.md) |
| `newsletter_queue` | newsletter | both | [customer-lists.md](customer-lists.md) |
| `newsletter_queue_link` | newsletter | both | [customer-lists.md](customer-lists.md) |
| `newsletter_queue_store_link` | newsletter | both | [customer-lists.md](customer-lists.md) |
| `newsletter_subscriber` | newsletter | both | [customer-lists.md](customer-lists.md) |
| `newsletter_template` | newsletter | both | [customer-lists.md](customer-lists.md) |
| `oauth_consumer` | integration | both | [admin-and-content.md](admin-and-content.md) |
| `oauth_nonce` | integration | both | [admin-and-content.md](admin-and-content.md) |
| `oauth_token` | integration | both | [customers.md](customers.md) |
| `oauth_token_request_log` | integration | both | [admin-and-content.md](admin-and-content.md) |
| `pagebuilder_template` | page-builder | both | [system-tables.md](system-tables.md) |
| `password_reset_request_event` | security | both | [admin-and-content.md](admin-and-content.md) |
| `payment_services_order_data_production_submitted_hash` | payment-services-saas-export | both | [system-tables.md](system-tables.md) |
| `payment_services_order_data_sandbox_submitted_hash` | payment-services-saas-export | both | [system-tables.md](system-tables.md) |
| `payment_services_order_status_data_prod_submitted_hash` | payment-services-saas-export | both | [system-tables.md](system-tables.md) |
| `payment_services_order_status_data_sandbox_submitted_hash` | payment-services-saas-export | both | [system-tables.md](system-tables.md) |
| `payment_services_store_data_production_submitted_hash` | payment-services-saas-export | both | [system-tables.md](system-tables.md) |
| `payment_services_store_data_sandbox_submitted_hash` | payment-services-saas-export | both | [system-tables.md](system-tables.md) |
| `paypal_billing_agreement` | paypal | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `paypal_billing_agreement_order` | paypal | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `paypal_cert` | paypal | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `paypal_payment_transaction` | paypal | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `paypal_settlement_report` | paypal | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `paypal_settlement_report_row` | paypal | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `persistent_session` | persistent | both | [customer-lists.md](customer-lists.md) |
| `product_alert_price` | product-alert | both | [customer-lists.md](customer-lists.md) |
| `product_alert_stock` | product-alert | both | [customer-lists.md](customer-lists.md) |
| `purchase_order` | purchase-order | B2B | [b2b.md](b2b.md) |
| `purchase_order_applied_rule` | purchase-order-rule | B2B | [b2b.md](b2b.md) |
| `purchase_order_applied_rule_approver` | purchase-order-rule | B2B | [b2b.md](b2b.md) |
| `purchase_order_approved_by` | purchase-order | B2B | [b2b.md](b2b.md) |
| `purchase_order_comment` | purchase-order | B2B | [b2b.md](b2b.md) |
| `purchase_order_company_config` | purchase-order | B2B | [b2b.md](b2b.md) |
| `purchase_order_log` | purchase-order | B2B | [b2b.md](b2b.md) |
| `purchase_order_rule` | purchase-order-rule | B2B | [b2b.md](b2b.md) |
| `purchase_order_rule_applies_to` | purchase-order-rule | B2B | [b2b.md](b2b.md) |
| `purchase_order_rule_approver` | purchase-order-rule | B2B | [b2b.md](b2b.md) |
| `queue` | mysql-mq | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `queue_lock` | message-queue | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `queue_message` | mysql-mq | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `queue_message_status` | mysql-mq | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `queue_poison_pill` | message-queue | both | [indexers-and-cron.md](indexers-and-cron.md) |
| `quote` | quote | both | [orders.md](orders.md) |
| `quote_address` | quote | both | [orders.md](orders.md) |
| `quote_address_item` | quote | both | [orders.md](orders.md) |
| `quote_coupons` | multicoupon | Adobe Commerce | [orders.md](orders.md) |
| `quote_id_mask` | quote | both | [orders.md](orders.md) |
| `quote_item` | quote | both | [orders.md](orders.md) |
| `quote_item_option` | quote | both | [orders.md](orders.md) |
| `quote_payment` | quote | both | [orders.md](orders.md) |
| `quote_preview` | checkout-staging | Adobe Commerce | [orders.md](orders.md) |
| `quote_shipping_rate` | quote | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `rating` | review | both | [reviews.md](reviews.md) |
| `rating_entity` | review | both | [reviews.md](reviews.md) |
| `rating_option` | review | both | [reviews.md](reviews.md) |
| `rating_option_vote` | review | both | [reviews.md](reviews.md) |
| `rating_option_vote_aggregated` | review | both | [reviews.md](reviews.md) |
| `rating_store` | review | both | [reviews.md](reviews.md) |
| `rating_title` | review | both | [reviews.md](reviews.md) |
| `release_notification_viewer_log` | release-notification | both | [admin-and-content.md](admin-and-content.md) |
| `report_compared_product_index` | reports | both | [admin-and-content.md](admin-and-content.md) |
| `report_event` | reports | both | [admin-and-content.md](admin-and-content.md) |
| `report_event_types` | reports | both | [admin-and-content.md](admin-and-content.md) |
| `report_viewed_product_aggregated_daily` | reports | both | [admin-and-content.md](admin-and-content.md) |
| `report_viewed_product_aggregated_monthly` | reports | both | [admin-and-content.md](admin-and-content.md) |
| `report_viewed_product_aggregated_yearly` | reports | both | [admin-and-content.md](admin-and-content.md) |
| `report_viewed_product_index` | reports | both | [admin-and-content.md](admin-and-content.md) |
| `reporting_counts` | new-relic-reporting | both | [admin-and-content.md](admin-and-content.md) |
| `reporting_module_status` | new-relic-reporting | both | [admin-and-content.md](admin-and-content.md) |
| `reporting_orders` | new-relic-reporting | both | [admin-and-content.md](admin-and-content.md) |
| `reporting_system_updates` | new-relic-reporting | both | [admin-and-content.md](admin-and-content.md) |
| `reporting_users` | new-relic-reporting | both | [admin-and-content.md](admin-and-content.md) |
| `requisition_list` | requisition-list | B2B | [b2b.md](b2b.md) |
| `requisition_list_item` | requisition-list | B2B | [b2b.md](b2b.md) |
| `review` | review | both | [reviews.md](reviews.md) |
| `review_detail` | review | both | [reviews.md](reviews.md) |
| `review_entity` | review | both | [reviews.md](reviews.md) |
| `review_entity_summary` | review | both | [reviews.md](reviews.md) |
| `review_status` | review | both | [reviews.md](reviews.md) |
| `review_store` | review | both | [reviews.md](reviews.md) |
| `sales_bestsellers_aggregated_daily` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_bestsellers_aggregated_monthly` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_bestsellers_aggregated_yearly` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_creditmemo` | sales | both | [orders.md](orders.md) |
| `sales_creditmemo_comment` | sales | both | [orders.md](orders.md) |
| `sales_creditmemo_grid` | sales | both | [orders.md](orders.md) |
| `sales_creditmemo_item` | sales | both | [orders.md](orders.md) |
| `sales_data_exporter_order_statuses` | sales-data-exporter | both | [orders.md](orders.md) |
| `sales_data_exporter_orders` | sales-data-exporter | both | [orders.md](orders.md) |
| `sales_invoice` | sales | both | [orders.md](orders.md) |
| `sales_invoice_comment` | sales | both | [orders.md](orders.md) |
| `sales_invoice_grid` | sales | both | [orders.md](orders.md) |
| `sales_invoice_item` | sales | both | [orders.md](orders.md) |
| `sales_invoiced_aggregated` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_invoiced_aggregated_order` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_order` | sales | both | [orders.md](orders.md) |
| `sales_order_address` | sales | both | [orders.md](orders.md) |
| `sales_order_aggregated_created` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_order_aggregated_updated` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_order_confirm_cancel` | order-cancellation | both | [orders.md](orders.md) |
| `sales_order_coupons` | multicoupon | Adobe Commerce | [orders.md](orders.md) |
| `sales_order_grid` | sales | both | [orders.md](orders.md) |
| `sales_order_item` | sales | both | [orders.md](orders.md) |
| `sales_order_payment` | sales | both | [orders.md](orders.md) |
| `sales_order_status` | sales | both | [orders.md](orders.md) |
| `sales_order_status_change_history` | sales | both | [orders.md](orders.md) |
| `sales_order_status_history` | sales | both | [orders.md](orders.md) |
| `sales_order_status_label` | sales | both | [orders.md](orders.md) |
| `sales_order_status_state` | sales | both | [orders.md](orders.md) |
| `sales_order_tax` | sales | both | [orders.md](orders.md) |
| `sales_order_tax_item` | sales | both | [orders.md](orders.md) |
| `sales_payment_transaction` | sales | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `sales_refunded_aggregated` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_refunded_aggregated_order` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_sequence_meta` | sales-sequence | both | [orders.md](orders.md) |
| `sales_sequence_profile` | sales-sequence | both | [orders.md](orders.md) |
| `sales_shipment` | sales | both | [orders.md](orders.md) |
| `sales_shipment_comment` | sales | both | [orders.md](orders.md) |
| `sales_shipment_grid` | sales | both | [orders.md](orders.md) |
| `sales_shipment_item` | sales | both | [orders.md](orders.md) |
| `sales_shipment_track` | sales | both | [orders.md](orders.md) |
| `sales_shipping_aggregated` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `sales_shipping_aggregated_order` | sales | both | [admin-and-content.md](admin-and-content.md) |
| `salesrule` | sales-rule | both | [promotions.md](promotions.md) |
| `salesrule_coupon` | sales-rule | both | [promotions.md](promotions.md) |
| `salesrule_coupon_aggregated` | sales-rule | both | [promotions.md](promotions.md) |
| `salesrule_coupon_aggregated_order` | sales-rule | both | [promotions.md](promotions.md) |
| `salesrule_coupon_aggregated_updated` | sales-rule | both | [promotions.md](promotions.md) |
| `salesrule_coupon_usage` | sales-rule | both | [promotions.md](promotions.md) |
| `salesrule_customer` | sales-rule | both | [promotions.md](promotions.md) |
| `salesrule_customer_group` | sales-rule-staging | Adobe Commerce | [promotions.md](promotions.md) |
| `salesrule_label` | sales-rule | both | [promotions.md](promotions.md) |
| `salesrule_product_attribute` | sales-rule-staging | Adobe Commerce | [promotions.md](promotions.md) |
| `salesrule_website` | sales-rule-staging | Adobe Commerce | [promotions.md](promotions.md) |
| `search_query` | search | both | [admin-and-content.md](admin-and-content.md) |
| `search_synonyms` | search | both | [admin-and-content.md](admin-and-content.md) |
| `sendfriend_log` | send-friend | both | [admin-and-content.md](admin-and-content.md) |
| `sequence_catalog_category` | catalog-staging | Adobe Commerce | [categories.md](categories.md) |
| `sequence_catalogrule` | catalog-rule-staging | Adobe Commerce | [orders.md](orders.md) |
| `sequence_cms_block` | cms-staging | Adobe Commerce | [orders.md](orders.md) |
| `sequence_cms_page` | cms-staging | Adobe Commerce | [orders.md](orders.md) |
| `sequence_product` | catalog-staging | Adobe Commerce | [products.md](products.md) |
| `sequence_product_bundle_option` | bundle-staging | Adobe Commerce | [products.md](products.md) |
| `sequence_product_bundle_selection` | bundle-staging | Adobe Commerce | [products.md](products.md) |
| `sequence_salesrule` | sales-rule-staging | Adobe Commerce | [orders.md](orders.md) |
| `shared_catalog` | shared-catalog | B2B | [b2b.md](b2b.md) |
| `shared_catalog_product_item` | shared-catalog | B2B | [b2b.md](b2b.md) |
| `sharedcatalog_category_permissions` | shared-catalog | B2B | [b2b.md](b2b.md) |
| `shipping_tablerate` | offline-shipping | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `sitemap` | sitemap | both | [admin-and-content.md](admin-and-content.md) |
| `staging_update` | staging | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `store` | store | both | [stores-and-config.md](stores-and-config.md) |
| `store_group` | store | both | [stores-and-config.md](stores-and-config.md) |
| `store_website` | store | both | [stores-and-config.md](stores-and-config.md) |
| `stores_data_exporter` | store-data-exporter | both | [system-tables.md](system-tables.md) |
| `support_backup` | support | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `support_backup_item` | support | Adobe Commerce | [system-tables.md](system-tables.md) |
| `support_report` | support | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `tax_calculation` | tax | both | [tax.md](tax.md) |
| `tax_calculation_rate` | tax | both | [tax.md](tax.md) |
| `tax_calculation_rate_title` | tax | both | [tax.md](tax.md) |
| `tax_calculation_rule` | tax | both | [tax.md](tax.md) |
| `tax_class` | tax | both | [tax.md](tax.md) |
| `tax_order_aggregated_created` | tax | both | [tax.md](tax.md) |
| `tax_order_aggregated_updated` | tax | both | [tax.md](tax.md) |
| `tfa_country_codes` | two-factor-auth | both | [admin-and-content.md](admin-and-content.md) |
| `tfa_user_config` | two-factor-auth | both | [admin-and-content.md](admin-and-content.md) |
| `theme` | theme | both | [admin-and-content.md](admin-and-content.md) |
| `theme_file` | theme | both | [admin-and-content.md](admin-and-content.md) |
| `translation` | translation | both | [admin-and-content.md](admin-and-content.md) |
| `ui_bookmark` | ui | both | [admin-and-content.md](admin-and-content.md) |
| `url_rewrite` | url-rewrite | both | [urls.md](urls.md) |
| `variable` | variable | both | [admin-and-content.md](admin-and-content.md) |
| `variable_value` | variable | both | [admin-and-content.md](admin-and-content.md) |
| `vault_payment_token` | vault | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `vault_payment_token_order_payment_link` | vault | both | [payments-and-shipping.md](payments-and-shipping.md) |
| `visual_merchandiser_rule` | visual-merchandiser | Adobe Commerce | [adobe-commerce.md](adobe-commerce.md) |
| `webhooks_log` | adobe-commerce-webhooks | Adobe Commerce | [system-tables.md](system-tables.md) |
| `weee_tax` | weee | both | [tax.md](tax.md) |
| `widget` | widget | both | [admin-and-content.md](admin-and-content.md) |
| `widget_instance` | widget | both | [admin-and-content.md](admin-and-content.md) |
| `widget_instance_page` | widget | both | [admin-and-content.md](admin-and-content.md) |
| `widget_instance_page_layout` | widget | both | [admin-and-content.md](admin-and-content.md) |
| `wishlist` | wishlist | both | [customer-lists.md](customer-lists.md) |
| `wishlist_item` | wishlist | both | [customer-lists.md](customer-lists.md) |
| `wishlist_item_option` | wishlist | both | [customer-lists.md](customer-lists.md) |

## Made by the framework, not by a schema file

| Table | Module | Edition | Described in |
|---|---|---|---|
| `cache` | framework | Both | [system-tables.md](system-tables.md) |
| `cache_tag` | framework | Both | [system-tables.md](system-tables.md) |
| `customer_grid_flat` | framework | Both | [system-tables.md](system-tables.md) |
| `design_config_grid_flat` | framework | Both | [system-tables.md](system-tables.md) |
| `flag` | framework | Both | [system-tables.md](system-tables.md) |
| `patch_list` | framework | Both | [system-tables.md](system-tables.md) |
| `session` | framework | Both | [system-tables.md](system-tables.md) |
| `setup_module` | framework | Both | [system-tables.md](system-tables.md) |
