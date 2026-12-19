import {Router} from 'express';
import {
  getBootstrap,
  getProductDetail,
  getShopBySlug,
  getShopLocationsForCart,
  listProducts,
  listShops,
  searchSuggestions,
  validateCoupon,
} from '../controllers/storeController.ts';
import {optionalCustomerAuth} from '../middleware/auth.ts';
import {listActiveBroadcasts, recordBroadcastClick, recordBroadcastView} from '../controllers/broadcastController.ts';
import {listPublicProductQuestions} from '../controllers/engagementController.ts';

const router = Router();

router.get('/bootstrap', optionalCustomerAuth, getBootstrap);
router.get('/shops', listShops);
router.get('/shops/:slug', getShopBySlug);
router.get('/shop-locations', getShopLocationsForCart);
router.get('/products', listProducts);
router.get('/products/suggest', searchSuggestions);
router.get('/products/:slug', getProductDetail);
router.get('/products/:slug/questions', listPublicProductQuestions);
router.post('/coupons/validate', validateCoupon);
router.get('/broadcasts', listActiveBroadcasts);
router.post('/broadcasts/:id/view', recordBroadcastView);
router.post('/broadcasts/:id/click', recordBroadcastClick);

export default router;
