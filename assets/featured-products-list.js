import { mediaQueryLarge, requestIdleCallback, startViewTransition } from '@theme/utilities';
import PaginatedList from '@theme/paginated-list';
import { ThemeEvents } from '@theme/events';

/**
 * A custom element that manages featured products across all pages
 * Features:
 * - Collects all featured products from all pages and displays them at the top
 * - Non-featured products appear below featured products
 * - When sorting/filtering: Returns to normal Shopify behavior
 */
class FeaturedProductsList extends PaginatedList {
  /** @type {Set<string>} - All featured product IDs from the entire collection */
  #allFeaturedProductIds = new Set();

  /** @type {number} - Maximum number of featured products to display on first page */
  #maxFeatured = 15;

  /** @type {boolean} - Whether featured logic is active (disabled when filtering/sorting) */
  #isFeaturedModeActive = true;

  /** @type {boolean} - Whether all featured products have been fetched */
  #allFeaturedFetched = false;

  /** @type {boolean} - Whether a filter/sort update was received */
  #filterChanged = false;

  /** @type {MutationObserver | undefined} */
  #gridObserver;

  connectedCallback() {
    super.connectedCallback();

    mediaQueryLarge.addEventListener('change', this.#handleMediaQueryChange);
    this.setAttribute('initialized', '');

    this.#maxFeatured = parseInt(this.getAttribute('max-featured-products') || '15', 10);
    this.#isFeaturedModeActive = !this.#hasActiveFilterOrSort();

    if (!this.#isFeaturedModeActive) {
      this.#revealAllHiddenProducts();
    }

    // Fetch all featured products from collection upfront
    if (this.#isFeaturedModeActive) {
      this.#fetchAllFeaturedProducts();
    }

    // Setup observer to intercept new products being added
    this.#setupGridObserver();

    // Disable featured logic when filters/sorts are applied
    document.addEventListener(ThemeEvents.FilterUpdate, this.#handleFilterUpdate);
  }

  updatedCallback() {
    super.updatedCallback();

    // Reset observer when the section rerenders
    if (this.#gridObserver) {
      this.#gridObserver.disconnect();
      this.#gridObserver = undefined;
    }

    this.#isFeaturedModeActive = !this.#hasActiveFilterOrSort();
    if (!this.#isFeaturedModeActive || this.#filterChanged) {
      this.#allFeaturedProductIds.clear();
      this.#allFeaturedFetched = false;
      this.#revealAllHiddenProducts();
      this.#filterChanged = false;
    } else if (this.#isFeaturedModeActive && !this.#allFeaturedFetched) {
      // Refetch featured products if they haven't been fetched yet
      this.#fetchAllFeaturedProducts();
    }

    this.#setupGridObserver();
  }

  disconnectedCallback() {
    mediaQueryLarge.removeEventListener('change', this.#handleMediaQueryChange);
    document.removeEventListener(ThemeEvents.FilterUpdate, this.#handleFilterUpdate);
    if (this.#gridObserver) {
      this.#gridObserver.disconnect();
    }
    super.disconnectedCallback();
  }

  /**
   * Sets up observer to manage featured products as grid changes
   */
  #setupGridObserver() {
    requestIdleCallback(() => {
      const { grid } = this.refs;
      if (!grid) return;

      this.#gridObserver = new MutationObserver((mutations) => {
        if (!this.#isFeaturedModeActive || !this.#allFeaturedFetched) return;

        requestIdleCallback(() => {
          this.#processFeaturedProducts();
        });
      });

      this.#gridObserver.observe(grid, {
        childList: true,
        subtree: false,
      });
    });
  }

  /**
   * Handle filter updates by disabling featured logic
   */
  #handleFilterUpdate = () => {
    this.#isFeaturedModeActive = false;
    this.#filterChanged = true;
    this.#allFeaturedProductIds.clear();
    this.#revealAllHiddenProducts();
  };

  /**
   * Fetch all featured products from the collection API
   */
  async #fetchAllFeaturedProducts() {
    try {
      const collectionHandle = this.#getCollectionHandle();
      if (!collectionHandle) return;

      // Fetch products from the collection (API returns up to 250 per call)
      let allProducts = [];
      let page = 1;
      let hasMore = true;

      while (hasMore && page <= 10) {
        // Fetch max 250 products per page
        const response = await fetch(
          `/collections/${collectionHandle}/products.json?limit=250&page=${page}`
        );

        if (!response.ok) break;

        const data = await response.json();
        if (Array.isArray(data.products)) {
          allProducts = allProducts.concat(data.products);
          // Stop if we got fewer than 250 (means this was the last page)
          hasMore = data.products.length === 250;
        } else {
          hasMore = false;
        }
        page++;
      }

      // Filter products with 'featured' tag and store their IDs
      allProducts.forEach((product) => {
        if (product.tags && product.tags.includes('featured')) {
          this.#allFeaturedProductIds.add(product.id.toString());
        }
      });

      this.#allFeaturedFetched = true;

      // Process featured products once fetched
      requestIdleCallback(() => {
        this.#processFeaturedProducts();
      });
    } catch (error) {
      console.error('Failed to fetch featured products:', error);
    }
  }

  /**
   * Get the collection handle from the page data or URL
   * @returns {string | null}
   */
  #getCollectionHandle() {
    // Try to get from window.theme if available
    if (window.theme?.collectionHandle) {
      return window.theme.collectionHandle;
    }

    // Try to extract from URL
    const pathMatch = window.location.pathname.match(/\/collections\/([^\/]+)/);
    if (pathMatch && pathMatch[1]) {
      return pathMatch[1];
    }

    // Try to find from page metadata
    const meta = document.querySelector('meta[property="og:url"]');
    if (meta) {
      const urlMatch = meta.content.match(/\/collections\/([^\/]+)/);
      if (urlMatch && urlMatch[1]) {
        return urlMatch[1];
      }
    }

    return null;
  }

  /**
   * Process featured products on grid changes
   */
  #processFeaturedProducts() {
    if (!this.#isFeaturedModeActive || !this.#allFeaturedFetched) return;

    const { grid, cards } = this.refs;
    if (!grid || !Array.isArray(cards) || cards.length === 0) return;

    // Separate all featured and non-featured cards using fetched IDs
    const featured = /** @type {HTMLElement[]} */ ([]);
    const nonFeatured = /** @type {HTMLElement[]} */ ([]);

    cards.forEach((card) => {
      if (card instanceof HTMLElement) {
        const productId = card.dataset.productId;
        if (productId && this.#allFeaturedProductIds.has(productId)) {
          featured.push(card);
        } else {
          nonFeatured.push(card);
        }
      }
    });

    // Move all featured products to the top
    const reorganizedCards = [...featured, ...nonFeatured];

    if (this.#hasOrderChanged(cards, reorganizedCards)) {
      this.#gridObserver?.disconnect();

      const fragment = document.createDocumentFragment();
      reorganizedCards.forEach((card) => {
        fragment.appendChild(card);
      });

      grid.innerHTML = '';
      grid.appendChild(fragment);

      if (this.#gridObserver) {
        this.#gridObserver.observe(grid, {
          childList: true,
          subtree: false,
        });
      }
    }
  }

  /**
   * Apply featured logic on first page: show featured cards first and fill the rest with non-featured cards.
   */
  #applyFeaturedLogicFirstPage() {
    // Delegate to main featured processing
    this.#processFeaturedProducts();
  }

  /**
   * Hide featured products that appear on later pages
   */
  #hideFeatureProductsOnLaterPages() {
    // No longer needed - featured products are shown from all pages
  }

  #revealAllHiddenProducts() {
    const { grid } = this.refs;
    if (!grid) return;

    grid.querySelectorAll('[data-featured-hidden]').forEach((card) => {
      card.removeAttribute('data-featured-hidden');

      if (card instanceof HTMLElement) {
        card.style.display = '';
      }
    });
  }

  #hasActiveFilterOrSort() {
    const searchParams = new URLSearchParams(window.location.search);
    const hasFilterParams = [...searchParams.keys()].some((key) => key.startsWith('filter.'));
    const hasSortParam = searchParams.has('sort_by');

    return hasFilterParams || hasSortParam;
  }

  /**
   * Check if the card order has changed (comparing first 20 items)
   * @param {HTMLElement[]} currentOrder
   * @param {HTMLElement[]} newOrder
   * @returns {boolean}
   */
  #hasOrderChanged(currentOrder, newOrder) {
    if (currentOrder.length !== newOrder.length) return true;

    for (let i = 0; i < currentOrder.length; i++) {
      if (currentOrder[i] !== newOrder[i]) {
        return true;
      }
    }

    return false;
  }

  /**
   * Updates the layout.
   *
   * @param {Event} event
   */
  updateLayout({ target }) {
    if (!(target instanceof HTMLInputElement)) return;

    this.#animateLayoutChange(target.value);
  }

  /**
   * Sets the layout.
   *
   * @param {string} value
   */
  #animateLayoutChange = async (value) => {
    const { grid } = this.refs;

    if (!grid) return;

    await startViewTransition(() => this.#setLayout(value), ['product-grid']);

    requestIdleCallback(() => {
      const viewport = mediaQueryLarge.matches ? 'desktop' : 'mobile';
      sessionStorage.setItem(`product-grid-view-${viewport}`, value);
    });
  };

  /**
   * Animates the layout change.
   *
   * @param {string} value
   */
  #setLayout(value) {
    const { grid } = this.refs;
    if (!grid) return;
    grid.setAttribute('product-grid-view', value);
  }

  /**
   * Handles the media query change event.
   *
   * @param {MediaQueryListEvent} event
   */
  #handleMediaQueryChange = (event) => {
    const targetElement = event.matches
      ? this.querySelector('[data-grid-layout="desktop-default-option"]')
      : this.querySelector('[data-grid-layout="mobile-option"]');

    if (!(targetElement instanceof HTMLInputElement)) return;

    targetElement.checked = true;
    this.#setLayout('default');
  };
}

if (!customElements.get('results-list')) {
  customElements.define('results-list', FeaturedProductsList);
}
