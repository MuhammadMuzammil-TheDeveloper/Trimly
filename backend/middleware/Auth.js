import jwt from "jsonwebtoken";
import * as userRepository from "../repository/userRepository.js";

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      return res.status(401).json({
        success: false,
        error: {
          code: "AUTH_HEADER_MISSING",
          message: "Token doesn't exist. Please login first",
        },
      });
    }

    const [scheme, token] = authHeader.split(" ");

    if (scheme !== "Bearer" || !token) {
      return res.status(401).json({
        success: false,
        error: {
          code: "TOKEN_FORMAT_INVALID",
          message: "Invalid token format. Use Bearer <token>",
        },
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_ACCESS_SECRET,
    );

    // A deleted/disabled account must lose access immediately, not at token expiry.
    if (!(await userRepository.isActiveUser(decoded.id))) {
      return res.status(401).json({
        success: false,
        error: {
          code: "USER_NOT_FOUND",
          message: "Account is disabled or no longer exists",
        },
      });
    }

    req.user = {
      id: decoded.id,
      email: decoded.email,
      roles: decoded.roles || [],
    };

    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({
        success: false,
        error: {
          code: "INVALID_TOKEN",
          message: "Invalid token. Please login again.",
        },
      });
    }
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        error: {
          code: "TOKEN_EXPIRED",
          message: "Token expired. Please login again.",
        },
      });
    }

    return res.status(500).json({
      success: false,
      error: {
        code: "AUTH_ERROR",
        message: "Authentication error during verification",
      },
    });
  }
};

export default authenticate;