import express from 'express';
import {Register, Login, getProfile, ForgotPassword, verifyResetToken, ResetPassword, updatePassword, VerifyOtp, Logout, RefreshToken,} from '../controller/authController.js';
import authenticate from '../middleware/Auth.js';
import { validateBody } from '../middleware/validateBody.js'; 
import { registerSchema } from '../validation/auth/registerValidation.js';
import { loginSchema } from '../validation/auth/loginValidation.js';
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  updatePasswordSchema,
} from '../validation/auth/passwordValidation.js';
import { verifyOtpSchema } from '../validation/auth/otpValidation.js';
import { refreshTokenSchema } from '../validation/auth/refreshTokenValidation.js';
import { strictAuthLimiter, refreshLimiter } from '../middleware/rateLimit.js';

const router = express.Router();

router.post('/register', strictAuthLimiter, validateBody(registerSchema), Register);
router.post('/login', strictAuthLimiter, validateBody(loginSchema), Login);
router.get('/profile', authenticate, getProfile);
router.post("/refresh-token", refreshLimiter, validateBody(refreshTokenSchema), RefreshToken);
router.post('/forgot-password', strictAuthLimiter, validateBody(forgotPasswordSchema), ForgotPassword);
router.get('/verify-reset-token/:token', strictAuthLimiter, verifyResetToken);
router.post('/reset-password', strictAuthLimiter, validateBody(resetPasswordSchema), ResetPassword);
router.patch('/update-password', authenticate, validateBody(updatePasswordSchema), updatePassword);
router.post("/verify-otp", strictAuthLimiter, validateBody(verifyOtpSchema), VerifyOtp); 
router.post("/logout", authenticate, Logout);
export default router;