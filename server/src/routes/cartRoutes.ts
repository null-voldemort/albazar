import {Router} from 'express';
import {
  clearCart,
  getCart,
  removeCartItem,
  setCartItem,
  syncCart,
} from '../controllers/cartController.ts';
import {requireCustomerAuth} from '../middleware/auth.ts';

const router = Router();

router.use(requireCustomerAuth);
router.get('/', getCart);
router.post('/sync', syncCart);
router.put('/items', setCartItem);
router.delete('/items/:productId', removeCartItem);
router.delete('/', clearCart);

export default router;
