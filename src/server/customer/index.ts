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
  confirmEmailVerification,
  loginCustomer,
  logoutAllCustomerSessions,
  logoutCustomer,
  registerCustomer,
  requestCustomerPasswordReset,
  resendVerification,
  type CustomerAuthConfig,
  type CustomerRequest,
  type LoginResult,
  type MailDeps,
  type PasswordChangeResult,
  type RegisterResult,
  type ResetResult,
} from './service';
export type { CreatedCustomerSession } from './sessions';
