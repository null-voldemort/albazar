import {Router} from 'express';
import {
  placeOrder,
  previewOrder,
  trackOrder,
} from '../controllers/orderController.ts';
import {optionalCustomerAuth} from '../middleware/auth.ts';
import {orderWriteLimiter, trackOrderLimiter} from '../middleware/rateLimit.ts';

const router = Router();

const wrap = (handler: (req: import('express').Request, res: import('express').Response) => Promise<void>) =>
  (req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => {
    handler(req, res).catch(next);
  };

router.post('/preview', optionalCustomerAuth, wrap(previewOrder));
router.post('/', orderWriteLimiter, optionalCustomerAuth, wrap(placeOrder));
router.get('/track', trackOrderLimiter, trackOrder);

export default router;
