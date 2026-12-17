import 'server-only';
export {
  createAddress,
  deleteAddress,
  getProfile,
  listAddresses,
  updateAddress,
  updateProfile,
} from './account';
export { deleteCustomerAccount, type DeletionResult } from './deletion';
export { authenticateCustomer } from './authenticate';
export { getCustomerAuthConfig } from './config';
export { CUSTOMER_COOKIE } from './constants';
export { clearCustomerCookie, customerCookie, readCustomerCookie } from './cookie';
export { LOGIN_PAGE, RESET_PAGE, VERIFY_PAGE } from './mail';
export {
  changeCustomerPassword,
  confirmCustomerPasswordReset,
  confirmEmailChange,
  confirmEmailVerification,
  loginCustomer,
  logoutAllCustomerSessions,
  logoutCustomer,
  registerCustomer,
  requestEmailChange,
  requestCustomerPasswordReset,
  resendVerification,
  type CustomerAuthConfig,
  type EmailChangeResult,
  type CustomerRequest,
  type LoginResult,
  type MailDeps,
  type PasswordChangeResult,
  type RegisterResult,
  type ResetResult,
} from './service';
export { revokeAllCustomerSessions, type CreatedCustomerSession } from './sessions';
