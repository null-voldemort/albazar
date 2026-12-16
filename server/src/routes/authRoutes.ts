import {Router, type NextFunction, type Request, type Response} from 'express';
import {
  forgotPassword,
  login,
  logout,
  me,
  resetPassword,
  signup,
} from '../controllers/authController.ts';
import {optionalCustomerAuth} from '../middleware/auth.ts';
import {authStrictLimiter} from '../middleware/rateLimit.ts';

const router = Router();
const wrap =
  (fn: (req: Request, res: Response, next: NextFunction) => any) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);

router.post('/signup', authStrictLimiter, wrap(signup));
router.post('/login', authStrictLimiter, wrap(login));
router.post('/logout', wrap(logout));
router.get('/me', optionalCustomerAuth, me);
router.post('/forgot-password', authStrictLimiter, wrap(forgotPassword));
router.post('/reset-password', authStrictLimiter, wrap(resetPassword));

export default router;
