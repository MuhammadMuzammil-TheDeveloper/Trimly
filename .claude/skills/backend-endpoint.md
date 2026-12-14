# Skill: Backend Endpoint Creation

When asked to create a new backend endpoint, follow this exact order strictly:

1. **Validation:** Add Joi schema to the EXISTING file in `validation/owner/` (e.g., `barberManagementValidation.js` or `ownerServiceValidation.js`). Do NOT create new validation files.
2. **Route:** Add the route in the EXISTING `route/` file (e.g., `ownerRoute.js`). Do NOT create new route files.
3. **Repository:** Add the DB query in the EXISTING `repository/` file (e.g., `barberBreakRepository.js`, `bookingRepository.js`). DO NOT import models anywhere else.
4. **Service:** Add business logic to the EXISTING service file (e.g., `ownerSalonBarberService.js`). If it's an owner route, use `verifyBranchOwnership(ownerId, branchId)`. Do NOT create new service files.
5. **Controller:** Add the function to the EXISTING controller file (e.g., `ownerController.js`). Extract `branchId` from `req.query` (GET/DELETE) or `req.body` (POST/PUT/PATCH). Map specific error codes to HTTP statuses. Do NOT create new controller files.
6. **Response Format:** Always use `{ success: true, data: {} }` or `{ success: false, error: { code, message } }`.

## Rules
- Never skip the Repository layer.
- Never import Mongoose models directly into Services or Controllers.
- Never create new files if an existing file can hold the code.
- Follow the existing pattern in similar functions (read the neighboring functions before writing).