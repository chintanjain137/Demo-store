# Demo-store

Created for Practical

## Featured Products Logic

This theme includes a custom featured product flow for collection pages:

- `sections/main-collection.liquid` renders the collection grid and marks products with `data-featured="true"` when the product has the `featured` tag.
- `assets/featured-products-list.js` extends the theme `PaginatedList` component to manage featured products during initial load and infinite scroll.
- `snippets/product-card.liquid` now displays a visible `Featured` badge for products tagged `featured`.

### How It Works

- **Fetches all products** from the collection API (handling pagination for collections with 250+ products)
- **Filters for featured tag** on the client side and stores all featured product IDs
- **Processes immediately** once the fetch completes, moving all featured products to the top
- **Continuously reorders** as new products load during infinite scroll—any newly loaded featured products automatically move to the top
- **No scroll required**—featured products are collected and displayed at the top from the initial page load

### Behavior Summary

- All featured products are displayed at the top of the collection, regardless of which page they appear on in Shopify's pagination.
- Non-featured products appear below featured products.
- Sorting and filtering disable the custom featured behavior and revert to normal Shopify collection behavior.
- When filtering/sorting is active, the featured reordering is disabled and all hidden products are revealed.

### Files involved

- `sections/main-collection.liquid`
- `assets/featured-products-list.js`
- `snippets/product-card.liquid`

