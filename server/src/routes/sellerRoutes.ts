import {Router, type NextFunction, type Request, type Response} from 'express';
import {
  changeSellerPassword,
  registerSeller,
  sellerLogin,
  sellerLogout,
  sellerMe,
} from '../controllers/sellerAuthController.ts';
import {
  createSellerCategory,
  createSellerFee,
  createSellerLocation,
  createSellerProduct,
  deleteSellerCategory,
  deleteSellerFee,
  deleteSellerLocation,
  deleteSellerProduct,
  getSellerDashboard,
  getSellerOrderDetail,
  getSellerShop,
  listSellerCategories,
  listSellerFees,
  listSellerLocations,
  listSellerOrders,
  listSellerProducts,
  updateSellerCategory,
  updateSellerFee,
  updateSellerLocation,
  updateSellerOrderStatus,
  updateSellerProduct,
  updateSellerShop,
  uploadSellerImages,
} from '../controllers/sellerPortalController.ts';
import {
  createSellerPayoutRequestEndpoint,
  getSellerFinance,
} from '../controllers/financeController.ts';
import {
  requireApprovedSeller,
  requireSellerAuth,
  setAdminNoStoreHeaders,
} from '../middleware/auth.ts';
import {adminAuthLimiter, adminSensitiveLimiter} from '../middleware/rateLimit.ts';
import {uploadMiddleware} from '../middleware/upload.ts';
import {listSellerDisputes, replySellerDispute, listSellerReviews, replySellerReview} from '../controllers/trustSafetyController.ts';
import {downloadEvidence, getEvidencePolicy, listSellerDisputeEvidence, uploadSellerDisputeEvidence} from '../controllers/trustEvidenceController.ts';
import {evidenceUploadMiddleware} from '../middleware/evidenceUpload.ts';
import {evidenceUploadLimiter} from '../middleware/rateLimit.ts';
import {answerSellerQuestion, listSellerQuestions} from '../controllers/engagementController.ts';

const router = Router();
const wrap =
  (fn: (req: Request, res: Response, next: NextFunction) => any) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);

// Never cache seller portal API responses
router.use(setAdminNoStoreHeaders);

// Public seller onboarding & login endpoints
router.post('/auth/register', adminAuthLimiter, wrap(registerSeller));
router.post('/auth/login', adminAuthLimiter, wrap(sellerLogin));
router.post('/auth/logout', wrap(sellerLogout));

// Authenticated seller endpoints (status check works for pending/rejected too)
router.use(requireSellerAuth);
router.get('/auth/me', sellerMe);
router.put('/auth/password', adminSensitiveLimiter, wrap(changeSellerPassword));

// Operational shop management endpoints strictly require Admin approval
router.use(requireApprovedSeller);

router.get('/trust/evidence-policy', getEvidencePolicy);
router.get('/trust/evidence/:id', wrap(downloadEvidence));
router.get('/dashboard', getSellerDashboard);
router.get('/finance', getSellerFinance);
router.post('/finance/payout-requests', adminSensitiveLimiter, wrap(createSellerPayoutRequestEndpoint));

router.post(
  '/upload',
  uploadMiddleware.array('images', 6),
  wrap(uploadSellerImages)
);

router.get('/shop', getSellerShop);
router.put('/shop', updateSellerShop);

router.get('/categories', listSellerCategories);
router.post('/categories', createSellerCategory);
router.put('/categories/:id', updateSellerCategory);
router.delete('/categories/:id', deleteSellerCategory);

router.get('/products', listSellerProducts);
router.post('/products', createSellerProduct);
router.put('/products/:id', updateSellerProduct);
router.delete('/products/:id', deleteSellerProduct);

router.get('/locations', listSellerLocations);
router.post('/locations', createSellerLocation);
router.put('/locations/:id', updateSellerLocation);
router.delete('/locations/:id', deleteSellerLocation);

router.get('/fees', listSellerFees);
router.post('/fees', createSellerFee);
router.put('/fees/:id', updateSellerFee);
router.delete('/fees/:id', deleteSellerFee);

router.get('/orders', listSellerOrders);
router.get('/orders/:id', getSellerOrderDetail);
router.patch('/orders/:id/status', updateSellerOrderStatus);
router.get('/reviews', listSellerReviews);
router.post('/reviews/:id/response', wrap(replySellerReview));
router.get('/questions', listSellerQuestions);
router.post('/questions/:id/answer', wrap(answerSellerQuestion));
router.get('/disputes', listSellerDisputes);
router.get('/disputes/:id/evidence', wrap(listSellerDisputeEvidence));
router.post('/disputes/:id/evidence', evidenceUploadLimiter, adminSensitiveLimiter, evidenceUploadMiddleware.single('file'), wrap(uploadSellerDisputeEvidence));
router.post('/disputes/:id/reply', wrap(replySellerDispute));

export default router;
