import {Router, type NextFunction, type Request, type Response} from 'express';
import {
  cancelOrder,
  changePassword,
  createAddress,
  deleteAddress,
  getOrderDetail,
  getProfile,
  listOrders,
  reorderItems,
  updateAddress,
  updateProfile,
} from '../controllers/accountController.ts';
import {requireCustomerAuth} from '../middleware/auth.ts';
import {createCustomerRefundRequest, listCustomerRefundRequests} from '../controllers/refundController.ts';
import {getCustomerShipmentForOrder} from '../controllers/shipmentController.ts';
import {getCustomerPayment, submitCustomerPayment} from '../controllers/paymentController.ts';
import {addCustomerWishlistItem, cancelCustomerProductAlert, createCustomerProductAlert, createProductQuestion, createMarketplaceReport, createCustomerSavedCart, deleteCustomerSavedCart, getCustomerNotificationPreferences,  listCustomerProductAlerts, listCustomerQuestions, listCustomerSavedCarts, listCustomerWishlist, removeCustomerWishlistItem, restoreCustomerSavedCart, updateCustomerNotificationPreferences} from '../controllers/engagementController.ts';
import {addCustomerSupportMessage, createCustomerDispute, createCustomerReview, createCustomerSupportTicket, getCustomerSupportMessages, listCustomerDisputes, listCustomerReviews, listEligibleReviewItems, listCustomerSupportTickets} from '../controllers/trustSafetyController.ts';
import {downloadEvidence, getEvidencePolicy, listCustomerTicketEvidence, uploadCustomerTicketEvidence, listCustomerDisputeEvidence, uploadCustomerDisputeEvidence} from '../controllers/trustEvidenceController.ts';
import {evidenceUploadMiddleware} from '../middleware/evidenceUpload.ts';
import {evidenceUploadLimiter} from '../middleware/rateLimit.ts';

const router = Router();
const wrap =
  (fn: (req: Request, res: Response, next: NextFunction) => any) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);

router.use(requireCustomerAuth);
router.get('/profile', getProfile);
router.put('/profile', updateProfile);
router.put('/password', wrap(changePassword));
router.post('/addresses', createAddress);
router.put('/addresses/:id', updateAddress);
router.delete('/addresses/:id', deleteAddress);
router.get('/orders', listOrders);
router.get('/orders/:orderNumber', getOrderDetail);
router.post('/orders/:orderNumber/cancel', cancelOrder);
router.post('/orders/:orderNumber/reorder', reorderItems);
router.get('/orders/:orderNumber/refund-requests', listCustomerRefundRequests);
router.post('/orders/:orderNumber/refund-requests', wrap(createCustomerRefundRequest));
router.get('/orders/:orderNumber/shipment', getCustomerShipmentForOrder);
router.get('/orders/:orderNumber/payment', getCustomerPayment);
router.post('/orders/:orderNumber/payment-reference', wrap(submitCustomerPayment));
router.get('/reviews/eligible', listEligibleReviewItems);
router.get('/reviews', listCustomerReviews);
router.post('/orders/:orderNumber/items/:itemId/reviews', wrap(createCustomerReview));
router.get('/trust/evidence-policy', getEvidencePolicy);
router.get('/trust/evidence/:id', wrap(downloadEvidence));
router.get('/support/tickets', listCustomerSupportTickets);
router.get('/support/tickets/:id/evidence', wrap(listCustomerTicketEvidence));
router.post('/support/tickets/:id/evidence', evidenceUploadLimiter, evidenceUploadMiddleware.single('file'), wrap(uploadCustomerTicketEvidence));
router.post('/support/tickets', wrap(createCustomerSupportTicket));
router.get('/support/tickets/:id/messages', getCustomerSupportMessages);
router.post('/support/tickets/:id/messages', wrap(addCustomerSupportMessage));
router.get('/disputes', listCustomerDisputes);
router.post('/disputes', wrap(createCustomerDispute));
router.get('/disputes/:id/evidence', wrap(listCustomerDisputeEvidence));
router.post('/disputes/:id/evidence', evidenceUploadLimiter, evidenceUploadMiddleware.single('file'), wrap(uploadCustomerDisputeEvidence));
router.get('/wishlist', listCustomerWishlist);
router.post('/wishlist/:productId', addCustomerWishlistItem);
router.delete('/wishlist/:productId', removeCustomerWishlistItem);
router.get('/saved-carts', listCustomerSavedCarts);
router.post('/saved-carts', wrap(createCustomerSavedCart));
router.post('/saved-carts/:id/restore', restoreCustomerSavedCart);
router.delete('/saved-carts/:id', deleteCustomerSavedCart);
router.get('/product-alerts', listCustomerProductAlerts);
router.post('/products/:productId/alerts', wrap(createCustomerProductAlert));
router.delete('/product-alerts/:id', cancelCustomerProductAlert);
router.get('/notification-preferences', getCustomerNotificationPreferences);
router.put('/notification-preferences', updateCustomerNotificationPreferences);
router.get('/questions', listCustomerQuestions);
router.post('/products/:productId/questions', wrap(createProductQuestion));
router.post('/reports', wrap(createMarketplaceReport));

export default router;
