import express from 'express';
import {Register, Login, getProfile, ForgotPassword, ResetPassword, updatePassword, VerifyOtp, Logout, RefreshToken,} from '../controller/authController.js';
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
import { RequestEmailChange, VerifyEmailChange, CheckPhoneChange, VerifyPhoneChange } from '../controller/contactChangeController.js';
import {
  emailChangeRequestSchema,
  emailChangeVerifySchema,
  phoneChangeRequestSchema,
  phoneChangeVerifySchema,
} from '../validation/auth/contactValidation.js';

const router = express.Router();

router.post('/register', strictAuthLimiter, validateBody(registerSchema), Register);
router.post('/login', strictAuthLimiter, validateBody(loginSchema), Login);
router.get('/profile', authenticate, getProfile);
router.post("/refresh-token", refreshLimiter, validateBody(refreshTokenSchema), RefreshToken);
router.post('/forgot-password', strictAuthLimiter, validateBody(forgotPasswordSchema), ForgotPassword);
router.post('/reset-password', strictAuthLimiter, validateBody(resetPasswordSchema), ResetPassword);
router.patch('/update-password', authenticate, validateBody(updatePasswordSchema), updatePassword);
router.post("/verify-otp", strictAuthLimiter, validateBody(verifyOtpSchema), VerifyOtp); 
router.post("/logout", authenticate, Logout);

// Changing the signed-in user's email or phone: verified first, once every 15 days.
router.post('/change-email/request', strictAuthLimiter, authenticate, validateBody(emailChangeRequestSchema), RequestEmailChange);
router.post('/change-email/verify', strictAuthLimiter, authenticate, validateBody(emailChangeVerifySchema), VerifyEmailChange);
router.post('/change-phone/check', strictAuthLimiter, authenticate, validateBody(phoneChangeRequestSchema), CheckPhoneChange);
router.post('/change-phone/verify', strictAuthLimiter, authenticate, validateBody(phoneChangeVerifySchema), VerifyPhoneChange);
export default router;