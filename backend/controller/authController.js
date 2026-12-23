import * as registerService from "../services/auth/registerService.js";
import * as loginService from "../services/auth/loginService.js";
import * as passwordService from "../services/auth/passwordService.js";
import * as otpService from "../services/auth/otpService.js";
import * as logoutService from "../services/auth/logoutService.js";
import * as tokenService from "../services/auth/tokenService.js";
import * as userService from "../services/auth/userService.js";

// Maps Mongoose validation / duplicate-key errors to proper 4xx responses.
const handleDbError = (error, res) => {
  if (error.code === 11000) {
    const field = Object.keys(error.keyPattern || {})[0];
    const code = field === "phone" ? "PHONE_EXISTS" : "EMAIL_EXISTS";
    res.status(409).json({
      success: false,
      error: { code, message: "Account already exists" },
    });
    return true;
  }
  if (error.name === "ValidationError") {
    res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: error.message },
    });
    return true;
  }
  return false;
};

export const Register = async (req, res) => {
  try {
    const user = await registerService.registerUser(req.body);
    return res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: user,
    });
  } catch (error) {
    if (error.message === "EMAIL_EXISTS") {
      return res.status(409).json({
        success: false,
        error: { code: "EMAIL_EXISTS", message: "Email is already registered" },
      });
    }
    if (error.message === "PHONE_EXISTS") {
      return res.status(409).json({
        success: false,
        error: {
          code: "PHONE_EXISTS",
          message: "Phone number is already registered",
        },
      });
    }
    if (handleDbError(error, res)) return;
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const Login = async (req, res) => {
  try {
    const reqDetails = {
      ip: req.ip,
      userAgent: req.headers["user-agent"],
      deviceFcmToken: req.body.deviceFcmToken || null,
    };

    const result = await loginService.loginUser(req.body, reqDetails);
    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: result,
    });
  } catch (error) {
    if (error.message === "INVALID_CREDENTIALS") {
      return res.status(401).json({
        success: false,
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password",
        },
      });
    }
    if (error.message === "IDENTIFIER_REQUIRED") {
      return res.status(400).json({
        success: false,
        error: {
          code: "IDENTIFIER_REQUIRED",
          message: "Email or phone is required",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const getProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await userService.getUserProfile(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        error: { code: "USER_NOT_FOUND", message: "User profile not found" },
      });
    }

    return res.status(200).json({
      success: true,
      data: user,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const RefreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        error: {
          code: "REFRESH_TOKEN_REQUIRED",
          message: "Refresh token required",
        },
      });
    }

    const result = await tokenService.refreshAccessToken(refreshToken, {
      ip: req.ip,
      userAgent: req.headers["user-agent"],
    });

    return res.status(200).json({
      success: true,
      message: "Token refreshed",
      data: result,
    });
  } catch (error) {
    if (
      error.message === "INVALID_REFRESH_TOKEN" ||
      error.message === "TOKEN_REVOKED"
    ) {
      return res.status(401).json({
        success: false,
        error: {
          code: error.message,
          message: "Invalid or revoked refresh token",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const ForgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    await passwordService.requestPasswordReset(email);

    return res.status(200).json({
      success: true,
      message: "If the email is registered, a password reset link will be sent",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const verifyResetToken = async (req, res) => {
  try {
    const { token } = req.params;
    const result = await passwordService.verifyResetTokenService(token);

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const ResetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    await passwordService.resetPasswordWithToken(token, newPassword);

    return res.status(200).json({
      success: true,
      message:
        "Password reset successful. You can now login with your new password",
    });
  } catch (error) {
    if (error.message === "INVALID_OR_EXPIRED_TOKEN") {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_TOKEN",
          message: "Invalid or expired reset token",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const updatePassword = async (req, res) => {
  try {
    const userId = req.user.id;
    const { currentPassword, newPassword } = req.body;

    await passwordService.updateUserPassword(
      userId,
      currentPassword,
      newPassword,
    );

    return res.status(200).json({
      success: true,
      message: "Password updated successfully",
    });
  } catch (error) {
    if (error.message === "USER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "USER_NOT_FOUND", message: "User not found" },
      });
    }
    // 400 (not 401) so the app's token-refresh interceptor is not triggered.
    if (error.message === "INVALID_CURRENT_PASSWORD") {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_CURRENT_PASSWORD",
          message: "Current password is incorrect",
        },
      });
    }
    if (error.message === "SAME_PASSWORD") {
      return res.status(400).json({
        success: false,
        error: {
          code: "SAME_PASSWORD",
          message: "New password must be different from the current password",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const VerifyOtp = async (req, res) => {
  try {
    const { idToken, ...userData } = req.body;

    const newUser = await otpService.registerWithOtp(idToken, userData);

    return res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: newUser,
    });
  } catch (error) {
    if (error.message === "PHONE_EXISTS" || error.message === "EMAIL_EXISTS") {
      return res.status(409).json({
        success: false,
        error: { code: error.message, message: "Account already exists" },
      });
    }
    if (
      error.message === "NO_PHONE_NUMBER" ||
      [
        "auth/argument-error",
        "auth/id-token-expired",
        "auth/id-token-revoked",
        "auth/invalid-id-token",
      ].includes(error.code)
    ) {
      return res.status(401).json({
        success: false,
        error: {
          code: "INVALID_TOKEN",
          message: "Invalid or expired Firebase token",
        },
      });
    }
    if (handleDbError(error, res)) return;
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const Logout = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken || typeof refreshToken !== "string") {
      return res.status(400).json({
        success: false,
        error: {
          code: "REFRESH_TOKEN_REQUIRED",
          message: "Refresh token is required",
        },
      });
    }

    await logoutService.logoutUser(refreshToken, req.user.id);

    return res.status(200).json({
      success: true,
      message: "Logout successful",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: {
        code: "SERVER_ERROR",
        message: "Internal server error",
      },
    });
  }
};
