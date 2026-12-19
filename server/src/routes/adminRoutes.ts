import {Router, type NextFunction, type Request, type Response} from 'express';
import {getOperationsOverview} from '../controllers/operationsController.ts';
import {getIntegrationReadiness, listPayments, listAdminNotifications, reviewPayment, retryAdminNotification} from '../controllers/paymentController.ts';
import {
  adminLogin,
  adminLogout,
  adminMe,
  startAdminMfaEnrollment,
  completeAdminMfaEnrollment,
  verifyAdminMfaLogin,
  resetStaffAdminMfa,
  changeOwnAdminPassword,
  createStaff,
  deleteStaff,
  getSetupStatus,
  listStaff,
  revokeStaffSessions,
  setupInitialAdmin,
  updateStaff,
} from '../controllers/adminAuthController.ts';
import {
  bulkProductAction,
  createAdminBackupNow,
  createBanner,
  createCategory,
  createCoupon,
  createAdminProduct,
  createTimeSlot,
  createZone,
  deleteBanner,
  deleteCategory,
  deleteCoupon,
  deleteAdminProduct,
  deleteTimeSlot,
  deleteZone,
  downloadAdminBackup,
  exportProductsCsv,
  getAdminSettings,
  getAdminDatabaseHealth,
  verifyAdminBackup,
  importProductsCsv,
  listAdminBackups,
  listAdminBanners,
  listAdminCategories,
  listAdminCoupons,
  listAdminLogs,
  listAdminProducts,
  listAdminTimeSlots,
  listAdminZones,
  updateBanner,
  updateCategory,
  updateCoupon,
  updateAdminProduct,
  updateAdminSettings,
  updateTimeSlot,
  updateZone,
  uploadImages,
} from '../controllers/adminCatalogController.ts';
import {
  generateCustomerResetToken,
  getAdminOrderDetail,
  getCustomerOrders,
  getDashboard,
  getOrderAlerts,
  listAdminOrders,
  listCustomers,
  setCustomerTempPassword,
  toggleCustomerBlock,
  updateAdminOrder,
  updateOrderCash,
  updateOrderStatus,
} from '../controllers/adminOrdersController.ts';
import {
  addAdminShopLocation,
  createOfficialShop,
  deleteAdminShopLocation,
  listAdminSellers,
  listAdminShopLocations,
  listAdminShops,
  reviewSellerApplication,
  updateAdminShop,
} from '../controllers/adminMarketplaceController.ts';
import {
  getAdminFinanceOverview,
  listAdminPayoutRequests,
  listOpeningBalanceCandidates,
  recordSellerOpeningBalance,
  reviewPayoutRequest,
} from '../controllers/financeController.ts';
import {listAdminRefundRequests, reviewAdminRefundRequest} from '../controllers/refundController.ts';
import {addAdminShipmentEvent, getAdminShipment, listAdminShipments, upsertAdminShipment} from '../controllers/shipmentController.ts';
import {addAdminSupportMessage, createManualRiskFlag, getAdminSupportMessages, getTrustSafetyOverview, listAdminDisputes, listAdminReviews, listAdminRiskFlags, listAdminSupportTickets, listSupportAssignees, moderateReview, reviewRiskFlag, updateAdminDispute, updateAdminSupportTicket} from '../controllers/trustSafetyController.ts';
import {listAdminMarketplaceReports, listAdminProductQuestions, moderateProductQuestion, reviewMarketplaceReport} from '../controllers/engagementController.ts';
import {
  getAdminSecurityOverview,
  getAdminIdentityTimeline,
  listAdminSecuritySessions,
  listAdminSecurityEvents,
  listAdminLockedAccounts,
  revokeAdminSecuritySession,
  revokeAccountSecuritySessions,
  unlockAdminSecurityAccount,
} from '../controllers/adminSecurityController.ts';
import {downloadEvidence, getEvidencePolicy, listAdminTicketEvidence, uploadAdminTicketEvidence, listAdminDisputeEvidence, uploadAdminDisputeEvidence} from '../controllers/trustEvidenceController.ts';
import {evidenceUploadMiddleware} from '../middleware/evidenceUpload.ts';
import {
  requireAdminAuth,
  requireAnyPermission,
  requirePermission,
  requireSuperAdmin,
  setAdminNoStoreHeaders,
} from '../middleware/auth.ts';
import {adminAuthLimiter, adminSensitiveLimiter, evidenceUploadLimiter} from '../middleware/rateLimit.ts';
import {uploadMiddleware} from '../middleware/upload.ts';
import {
  createBroadcast,
  deleteBroadcast,
  listAdminBroadcasts,
  searchBroadcastTargets,
  setBroadcastActive,
  updateBroadcast,
} from '../controllers/broadcastController.ts';

const router = Router();
const wrap =
  (fn: (req: Request, res: Response, next: NextFunction) => any) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);

// Never cache admin API responses
router.use(setAdminNoStoreHeaders);

// Public admin auth endpoints (strictly rate-limited)
router.get('/auth/setup-status', getSetupStatus);
router.post('/auth/setup-initial', adminAuthLimiter, wrap(setupInitialAdmin));
router.post('/auth/login', adminAuthLimiter, wrap(adminLogin));
router.post('/auth/mfa/enroll/start', adminAuthLimiter, wrap(startAdminMfaEnrollment));
router.post('/auth/mfa/enroll/verify', adminAuthLimiter, wrap(completeAdminMfaEnrollment));
router.post('/auth/mfa/verify', adminAuthLimiter, wrap(verifyAdminMfaLogin));
router.post('/auth/logout', wrap(adminLogout));

// Protected admin/moderator endpoints
router.use(requireAdminAuth);

router.get('/auth/me', adminMe);
router.put('/auth/password', adminSensitiveLimiter, wrap(changeOwnAdminPassword));

// Dashboard & Order Alerts
router.get(
  '/dashboard',
  requireAnyPermission(['dashboard', 'orders', 'products', 'customers', 'sellers']),
  getDashboard
);
router.get('/orders/alerts', requirePermission('orders'), getOrderAlerts);

// Image upload (restricted to content/catalog roles)
router.post(
  '/upload',
  requireAnyPermission(['products', 'categories', 'banners', 'settings']),
  uploadMiddleware.array('images', 6),
  wrap(uploadImages)
);

// Orders
router.get('/orders', requirePermission('orders'), listAdminOrders);
router.get('/orders/:id', requirePermission('orders'), getAdminOrderDetail);
router.patch('/orders/:id/status', requirePermission('orders'), updateOrderStatus);
router.patch('/orders/:id/cash', requirePermission('orders'), updateOrderCash);
router.put('/orders/:id', requirePermission('orders'), updateAdminOrder);
router.get('/orders/:id/shipment', requirePermission('delivery'), getAdminShipment);
router.put('/orders/:id/shipment', adminSensitiveLimiter, requirePermission('delivery'), wrap(upsertAdminShipment));
router.post('/orders/:id/shipment/events', adminSensitiveLimiter, requirePermission('delivery'), wrap(addAdminShipmentEvent));
router.get('/shipments', requirePermission('delivery'), listAdminShipments);

// Products
router.get('/products', requirePermission('products'), listAdminProducts);
router.post('/products', requirePermission('products'), createAdminProduct);
router.put('/products/:id', requirePermission('products'), updateAdminProduct);
router.delete('/products/:id', requirePermission('products'), deleteAdminProduct);
router.post('/products/bulk', requirePermission('products'), bulkProductAction);
router.get('/products/export/csv', requirePermission('products'), exportProductsCsv);
router.post('/products/import/csv', requirePermission('products'), importProductsCsv);

// Categories
router.get('/categories', requirePermission('categories'), listAdminCategories);
router.post('/categories', requirePermission('categories'), createCategory);
router.put('/categories/:id', requirePermission('categories'), updateCategory);
router.delete('/categories/:id', requirePermission('categories'), deleteCategory);

// Delivery Zones & Time Slots
router.get('/delivery-zones', requirePermission('delivery'), listAdminZones);
router.post('/delivery-zones', requirePermission('delivery'), createZone);
router.put('/delivery-zones/:id', requirePermission('delivery'), updateZone);
router.delete('/delivery-zones/:id', requirePermission('delivery'), deleteZone);

router.get('/delivery-slots', requirePermission('delivery'), listAdminTimeSlots);
router.post('/delivery-slots', requirePermission('delivery'), createTimeSlot);
router.put('/delivery-slots/:id', requirePermission('delivery'), updateTimeSlot);
router.delete('/delivery-slots/:id', requirePermission('delivery'), deleteTimeSlot);

// Customers / Userbase
router.get('/customers', requirePermission('customers'), wrap(listCustomers));
router.get('/customers/:id/orders', requirePermission('customers'), getCustomerOrders);
router.patch('/customers/:id/block', requirePermission('customers'), wrap(toggleCustomerBlock));
router.post('/customers/:id/reset-token', adminSensitiveLimiter, requirePermission('customers'), wrap(generateCustomerResetToken));
router.post('/customers/:id/temp-password', adminSensitiveLimiter, requirePermission('customers'), wrap(setCustomerTempPassword));

// Banners
router.get('/banners', requirePermission('banners'), listAdminBanners);
router.post('/banners', requirePermission('banners'), createBanner);
router.put('/banners/:id', requirePermission('banners'), updateBanner);
router.delete('/banners/:id', requirePermission('banners'), deleteBanner);

// Offer broadcasts (homepage poster popups)
router.get('/broadcasts', requirePermission('banners'), listAdminBroadcasts);
router.get('/broadcasts/targets', requirePermission('banners'), searchBroadcastTargets);
router.post('/broadcasts', requirePermission('banners'), createBroadcast);
router.put('/broadcasts/:id', requirePermission('banners'), updateBroadcast);
router.patch('/broadcasts/:id/active', requirePermission('banners'), setBroadcastActive);
router.delete('/broadcasts/:id', requirePermission('banners'), deleteBroadcast);

// Coupons
router.get('/coupons', requirePermission('coupons'), listAdminCoupons);
router.post('/coupons', requirePermission('coupons'), createCoupon);
router.put('/coupons/:id', requirePermission('coupons'), updateCoupon);
router.delete('/coupons/:id', requirePermission('coupons'), deleteCoupon);

// Settings
router.get('/settings', requirePermission('settings'), wrap(getAdminSettings));
router.put('/settings', requirePermission('settings'), wrap(updateAdminSettings));

// Database Backups and operational diagnostics (Primary Owner / Super Admin only)
router.get('/operations/overview', adminSensitiveLimiter, requireSuperAdmin, getOperationsOverview);
router.get('/integrations/overview', requireSuperAdmin, getIntegrationReadiness);
router.get('/payments/intents', requirePermission('finance'), listPayments);
router.patch('/payments/intents/:id', adminSensitiveLimiter, requireSuperAdmin, reviewPayment);
router.get('/notifications/outbox', requireSuperAdmin, listAdminNotifications);
router.post('/notifications/outbox/:id/retry', adminSensitiveLimiter, requireSuperAdmin, retryAdminNotification);
router.get('/database/health', adminSensitiveLimiter, requireSuperAdmin, getAdminDatabaseHealth);
router.get('/backups', requireSuperAdmin, listAdminBackups);
router.post('/backups/:filename/verify', adminSensitiveLimiter, requireSuperAdmin, verifyAdminBackup);
router.post('/backups', adminSensitiveLimiter, requireSuperAdmin, wrap(createAdminBackupNow));
router.get('/backups/:filename', adminSensitiveLimiter, requireSuperAdmin, downloadAdminBackup);

// Moderators & Team Access Control (Primary Owner / Super Admin only)
router.get('/staff', requireSuperAdmin, wrap(listStaff));
router.post('/staff', adminSensitiveLimiter, requireSuperAdmin, wrap(createStaff));
router.put('/staff/:id', adminSensitiveLimiter, requireSuperAdmin, wrap(updateStaff));
router.post('/staff/:id/revoke', adminSensitiveLimiter, requireSuperAdmin, wrap(revokeStaffSessions));
router.delete('/staff/:id', adminSensitiveLimiter, requireSuperAdmin, wrap(deleteStaff));


// Primary-owner Security Centre: session inventory, sign-in activity and lockout controls.
router.get('/security/overview', requireSuperAdmin, wrap(getAdminSecurityOverview));
router.post('/auth/mfa/staff/:id/reset', adminSensitiveLimiter, requireSuperAdmin, wrap(resetStaffAdminMfa));
router.get('/identity/:accountType/:accountId/timeline', requireSuperAdmin, wrap(getAdminIdentityTimeline));
router.get('/security/sessions', requireSuperAdmin, wrap(listAdminSecuritySessions));
router.get('/security/events', requireSuperAdmin, wrap(listAdminSecurityEvents));
router.get('/security/locked-accounts', requireSuperAdmin, wrap(listAdminLockedAccounts));
router.post('/security/sessions/:sessionId/revoke', adminSensitiveLimiter, requireSuperAdmin, wrap(revokeAdminSecuritySession));
router.post('/security/accounts/:accountType/:accountId/revoke-sessions', adminSensitiveLimiter, requireSuperAdmin, wrap(revokeAccountSecuritySessions));
router.post('/security/accounts/:accountType/:accountId/unlock', adminSensitiveLimiter, requireSuperAdmin, wrap(unlockAdminSecurityAccount));

// Marketplace Sellers & Official Shops
router.get('/sellers', requirePermission('sellers'), wrap(listAdminSellers));
router.patch('/sellers/:id/review', adminSensitiveLimiter, requirePermission('sellers'), wrap(reviewSellerApplication));
router.get('/shops', requireAnyPermission(['sellers', 'products', 'categories', 'orders']), listAdminShops);
router.post('/shops', adminSensitiveLimiter, requirePermission('sellers'), createOfficialShop);
router.put('/shops/:id', adminSensitiveLimiter, requirePermission('sellers'), updateAdminShop);
router.get('/shops/:id/locations', requireAnyPermission(['sellers', 'delivery']), listAdminShopLocations);
router.post('/shops/:id/locations', requireAnyPermission(['sellers', 'delivery']), addAdminShopLocation);
router.delete('/shops/:id/locations/:locId', requireAnyPermission(['sellers', 'delivery']), deleteAdminShopLocation);

// Financial ledger and seller settlements
router.get('/finance/overview', requirePermission('finance'), getAdminFinanceOverview);
router.get('/finance/payout-requests', requirePermission('finance'), listAdminPayoutRequests);
router.get('/finance/opening-balances/shops', requirePermission('finance'), listOpeningBalanceCandidates);
router.post('/finance/opening-balances', adminSensitiveLimiter, requireSuperAdmin, wrap(recordSellerOpeningBalance));
router.get('/finance/refund-requests', requirePermission('finance'), listAdminRefundRequests);
router.patch('/finance/refund-requests/:id', adminSensitiveLimiter, requireSuperAdmin, wrap(reviewAdminRefundRequest));
router.patch('/finance/payout-requests/:id', adminSensitiveLimiter, requireSuperAdmin, wrap(reviewPayoutRequest));

// Activity Logs
router.get('/logs', requirePermission('logs'), listAdminLogs);

// Reviews, customer support, order disputes and risk review queue
router.get('/trust/evidence-policy', requirePermission('trust'), getEvidencePolicy);
router.get('/trust/evidence/:id', requirePermission('trust'), wrap(downloadEvidence));
router.get('/trust/overview', requirePermission('trust'), getTrustSafetyOverview);
router.get('/trust/reviews', requirePermission('trust'), listAdminReviews);
router.patch('/trust/reviews/:id', adminSensitiveLimiter, requirePermission('trust'), moderateReview);
router.get('/trust/assignees', requirePermission('trust'), listSupportAssignees);
router.get('/trust/tickets', requirePermission('trust'), listAdminSupportTickets);
router.get('/trust/tickets/:id/messages', requirePermission('trust'), getAdminSupportMessages);
router.get('/trust/tickets/:id/evidence', requirePermission('trust'), wrap(listAdminTicketEvidence));
router.post('/trust/tickets/:id/evidence', evidenceUploadLimiter, adminSensitiveLimiter, requirePermission('trust'), evidenceUploadMiddleware.single('file'), wrap(uploadAdminTicketEvidence));
router.patch('/trust/tickets/:id', adminSensitiveLimiter, requirePermission('trust'), updateAdminSupportTicket);
router.post('/trust/tickets/:id/messages', adminSensitiveLimiter, requirePermission('trust'), addAdminSupportMessage);
router.get('/trust/disputes', requirePermission('trust'), listAdminDisputes);
router.get('/trust/disputes/:id/evidence', requirePermission('trust'), wrap(listAdminDisputeEvidence));
router.post('/trust/disputes/:id/evidence', evidenceUploadLimiter, adminSensitiveLimiter, requirePermission('trust'), evidenceUploadMiddleware.single('file'), wrap(uploadAdminDisputeEvidence));
router.patch('/trust/disputes/:id', adminSensitiveLimiter, requirePermission('trust'), updateAdminDispute);
router.get('/trust/questions', requirePermission('trust'), listAdminProductQuestions);
router.patch('/trust/questions/:id', adminSensitiveLimiter, requirePermission('trust'), moderateProductQuestion);
router.get('/trust/reports', requirePermission('trust'), listAdminMarketplaceReports);
router.patch('/trust/reports/:id', adminSensitiveLimiter, requirePermission('trust'), reviewMarketplaceReport);
router.get('/trust/risk-flags', requirePermission('trust'), listAdminRiskFlags);
router.post('/trust/risk-flags', adminSensitiveLimiter, requirePermission('trust'), createManualRiskFlag);
router.patch('/trust/risk-flags/:id', adminSensitiveLimiter, requirePermission('trust'), reviewRiskFlag);

export default router;
