export const loadPublicLanding = () => import('../components/PublicLanding.jsx');
export const loadFeaturesPage = () => import('../components/FeaturesPage.jsx');
export const loadBenchmarksPage = () => import('../components/BenchmarksPage.jsx');
export const loadDocsApp = () => import('../components/docs/DocsApp.jsx');
export const loadPricingPage = () => import('../components/PricingPage.jsx');

export function prefetchPublicRoute(routeId) {
  switch (routeId) {
    case 'landing':
      void loadPublicLanding();
      break;
    case 'features':
      void loadFeaturesPage();
      break;
    case 'benchmarks':
      void loadBenchmarksPage();
      break;
    case 'docs':
      void loadDocsApp();
      break;
    case 'pricing':
      void loadPricingPage();
      break;
    default:
      break;
  }
}
