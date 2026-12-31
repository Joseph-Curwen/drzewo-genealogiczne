/* Granice zgłoszeń — wspólne dla serwera i formularza w przeglądarce (bez importów serwerowych). */

export const REPORT_MIN = 5;
export const REPORT_MAX = 2000;
export const REPORT_NAME_MAX = 60;
/** Ta sama sesja: najwyżej jedno zgłoszenie na pół minuty; wszyscy razem: najwyżej tyle na dobę (skrzynka i limit Resend). */
export const REPORT_COOLDOWN_SECONDS = 30;
export const REPORT_DAILY_LIMIT = 40;
