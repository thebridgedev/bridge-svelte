/**
 * @nebulr-group/bridge-svelte
 *
 * The Bridge for SvelteKit: sign-in in your own pages, workspaces, flags and
 * route guards, plans and checkout, the team panel and Live updates, on one
 * setting, the issuer. Server helpers are in `@nebulr-group/bridge-svelte/server`,
 * the default look in `@nebulr-group/bridge-svelte/styles`.
 */

// Setting up
export { bridgeBootstrap, FLAGS_DEPENDENCY, SESSION_DEPENDENCY } from './bootstrap.js';
export type { BridgeLayoutData, BridgeLoadEvent } from './bootstrap.js';
export type { BridgeConfig, BridgeMessages, FlagRequirement, ResolvedConfig, RouteRule } from './core/config.js';
export { bridgeClient, bridgeConfig, getBridge, getConfig } from './core/client.js';
export { AUTH_PAGES, BILLING_PAGES } from './core/routes.js';
export type { AuthPage, BillingPage } from './core/routes.js';
export { decide, findRule, flagsAllow } from './core/guard.js';
export type { GuardDecision, GuardInput } from './core/guard.js';

// State
export { billing, flags, flagsStatus, liveStatus, me, plans, resource, session, signedIn, usage, user, workspace, workspaces } from './core/stores.js';
export type { Resource, ResourceStore } from './core/stores.js';
export { entitlements } from './core/entitlements.js';
export type { EntitlementsState } from './core/entitlements.js';
export { billingGate, billingLocked } from './core/billing-gate.js';
export { useQuota } from './core/quota.js';
export type { Quota, QuotaHandle, QuotaLevel, QuotaState } from './core/quota.js';

// Flags
export { canManageBilling, canManageTeam, flag, flagReason, requireFlag, useFlag } from './core/flags.js';

// Signing out
export { logout } from './core/logout.js';
export type { LogoutOptions, LogoutResult } from '@nebulr-group/bridge-auth-core';

// Calling your API
export { bridgeFetch } from './core/fetch.js';
export { closeUpgrade, onBridgeQuotaExceeded, openUpgrade, parseQuotaRefusal, readPaymentRequired, upgradeRequest } from './core/upgrade.js';
export type { BridgeQuotaRefusal, UpgradeDialogProps, UpgradeRequest } from './core/upgrade.js';

// Confirming it is you
export { cancelRecheck, confirmItIsYou, recheckRequest, withRecheck } from './core/recheck.js';
export type { RecheckRequest } from './core/recheck.js';

// What one sign-in screen hands to the next, for sign-in pages of your own
export { carryEmail, takeCarriedEmail } from './core/carry.js';

// Hand-off mode
export { handoffSignIn, readHandoff, returnToProgram } from './core/handoff.js';
export type { HandoffState } from './core/handoff.js';

// Copy
export { errorMessage, setUserLocale, translator } from './core/i18n.js';
export { PROFILE_LANGUAGES, providerName } from './core/profile.js';
export type { MenuHref } from './core/profile-menu.js';
export type { BridgeMessageKey, BridgeTranslator } from './core/i18n.js';
export type { PluginMessageKey } from './core/messages.js';

// The few auth-core names app code needs to use this package
export { BridgeError, codeRefusal, emailConfirmationOf, isBridgeError, isPasswordExpired, managedByProvider, needsRecheck, STANDARD_FLAGS, USER_LANGUAGES } from '@nebulr-group/bridge-auth-core';
export { encodeQr, qrPath } from './core/qr.js';
export type { QrCode as QrMatrix, QrLevel } from './core/qr.js';
export type { BillingGateState, Bridge, BridgeErrorKind, EmailCodeStep, Me, MyLogin, PendingEmailChange, ProfileField, QuotaSnapshot, RecheckMethod, SecondStepMethod, SecurityStatus, SessionState, SessionUser, SessionWorkspace, UserLanguage } from '@nebulr-group/bridge-auth-core';

// Components
export { default as BridgeBootstrap } from './components/BridgeBootstrap.svelte';
export { default as BridgeAuthRoutes } from './components/auth/BridgeAuthRoutes.svelte';
export { default as SignInForm } from './components/auth/SignInForm.svelte';
export { default as SignUpForm } from './components/auth/SignUpForm.svelte';
export { default as VerifyEmail } from './components/auth/VerifyEmail.svelte';
export { default as RecheckDialog } from './components/auth/RecheckDialog.svelte';
export { default as MagicLinkLanding } from './components/auth/MagicLinkLanding.svelte';
export { default as PasskeySetupLanding } from './components/auth/PasskeySetupLanding.svelte';
export { default as PasskeyOffer } from './components/auth/PasskeyOffer.svelte';
export { default as PasskeyManager } from './components/auth/PasskeyManager.svelte';
export { default as SecuritySettings } from './components/auth/SecuritySettings.svelte';
export { default as ChangePassword } from './components/auth/ChangePassword.svelte';
export { default as EmailCodeScreen } from './components/auth/EmailCodeScreen.svelte';
export { default as CheckYourEmail } from './components/auth/CheckYourEmail.svelte';
export { default as CodeInput } from './components/shared/CodeInput.svelte';
export { default as QrCode } from './components/shared/QrCode.svelte';
export { default as RecoveryCodes } from './components/shared/RecoveryCodes.svelte';
export { default as ConnectedTools } from './components/auth/ConnectedTools.svelte';
export { default as DeviceApproval } from './components/auth/DeviceApproval.svelte';
export { default as DeviceSignIn } from './components/auth/DeviceSignIn.svelte';
export { default as Approvals } from './components/auth/Approvals.svelte';
export { approvalRows, withAnswer } from './components/auth/approvals.js';
export type { ApprovalRow, ApprovalStatus, ListedApproval } from './components/auth/approvals.js';
export { default as DeleteAccount } from './components/auth/DeleteAccount.svelte';
export { toolRows, type ListedSession, type ToolRow } from './components/auth/connected-tools.js';
export { default as ForgotPassword } from './components/auth/ForgotPassword.svelte';
export { default as SetPassword } from './components/auth/SetPassword.svelte';
export { default as InviteLanding } from './components/auth/InviteLanding.svelte';
export { default as WorkspaceChooser } from './components/auth/WorkspaceChooser.svelte';
export { default as SocialButtons } from './components/auth/SocialButtons.svelte';
export { default as SecondStepForm } from './components/auth/SecondStepForm.svelte';
export { default as HandoffSignIn } from './components/auth/HandoffSignIn.svelte';
export { default as HostedSignIn } from './components/auth/HostedSignIn.svelte';
export { default as HostedCallback } from './components/auth/HostedCallback.svelte';
export { default as SignOutButton } from './components/auth/SignOutButton.svelte';
export { default as ProfileName } from './components/auth/ProfileName.svelte';
export { default as ProfileMenu } from './components/profile/ProfileMenu.svelte';
export { default as MyProfile } from './components/profile/MyProfile.svelte';
export { default as EmailSettings } from './components/profile/EmailSettings.svelte';
export { default as ProfileSecuritySettings } from './components/profile/SecuritySettings.svelte';
export { default as EmailChangeLanding } from './components/auth/EmailChangeLanding.svelte';
export { default as FeatureFlag } from './components/flags/FeatureFlag.svelte';
export type { FeatureFlagOffInfo } from './components/flags/FeatureFlag.svelte';
export { default as UpgradeDialog } from './components/billing/UpgradeDialog.svelte';
export { default as BridgeUpgradeDialog } from './components/billing/UpgradeDialog.svelte';
export { default as LiveStatusBadge } from './components/live/LiveStatusBadge.svelte';
export { default as TeamPanel } from './components/team/TeamPanel.svelte';
export { default as MemberList } from './components/team/MemberList.svelte';
export { default as InviteList } from './components/team/InviteList.svelte';
export { default as InviteDialog } from './components/team/InviteDialog.svelte';
export { default as EditMemberDialog } from './components/team/EditMemberDialog.svelte';
export { default as ConfirmDialog } from './components/team/ConfirmDialog.svelte';
export { default as WorkspaceForm } from './components/team/WorkspaceForm.svelte';
export { default as TermsNotice } from './components/shared/TermsNotice.svelte';
export { default as PhoneInput } from './components/shared/PhoneInput.svelte';
/** The password strength meter on its own (TBP-1086): use it in an app's own form, or leave it out. */
export { default as PasswordStrength } from './components/shared/PasswordStrength.svelte';
export { default as ProfileForm } from './components/team/ProfileForm.svelte';
export { default as ActivityList } from './components/team/ActivityList.svelte';
export { activitySearch, activityWhen } from './components/team/activity.js';
export { personWord, roleWord, whatOf, whoOf, type WordsEvent, type WordsLookup } from './components/team/activity-words.js';
export { default as BridgeBillingRoutes } from './components/billing/BridgeBillingRoutes.svelte';
export { default as PlanPicker } from './components/billing/PlanPicker.svelte';
export { default as BillingPortalButton } from './components/billing/BillingPortalButton.svelte';
export { default as SubscriptionStatus } from './components/billing/SubscriptionStatus.svelte';
export { default as CurrentPlan } from './components/billing/CurrentPlan.svelte';
export { default as CurrentUsage } from './components/billing/CurrentUsage.svelte';
export { default as NextInvoice } from './components/billing/NextInvoice.svelte';
export { default as BillingNotice } from './components/billing/BillingNotice.svelte';
export { default as BridgeBillingNotice } from './components/billing/BillingNotice.svelte';
export { default as QuotaBanner } from './components/billing/QuotaBanner.svelte';
export { default as BridgeQuotaBanner } from './components/billing/QuotaBanner.svelte';
export { default as QuotaGate } from './components/billing/QuotaGate.svelte';
export { default as Entitled } from './components/billing/Entitled.svelte';
export { default as CheckoutNotice } from './components/billing/CheckoutNotice.svelte';
export { default as AddCardButton } from './components/billing/AddCardButton.svelte';
export { default as BillingDetails } from './components/billing/BillingDetails.svelte';
export { default as Invoices } from './components/billing/Invoices.svelte';
export { default as Addons } from './components/billing/Addons.svelte';
export { addons } from './core/addons.js';
export type { Addon, WorkspaceAddon } from './core/addons.js';
export { default as InvoicePrint } from './components/billing/InvoicePrint.svelte';
// The shapes of the billing sections are auth-core's, under auth-core's names (BillingDetails, the data, is imported from auth-core: here it names the component).
export type { Invoice, InvoiceLine, InvoiceStatus, PaysBy } from './core/invoices.js';
