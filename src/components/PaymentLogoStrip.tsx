export interface PaymentLogo {
  name: string;
  src: string;
}

/**
 * Payment apps and banks matching Cashfree India UPI & Net Banking methods
 * extracted from the uploaded payment-logo-strip package.
 */
export const PAYMENT_LOGOS: PaymentLogo[] = [
  { name: 'Google Pay', src: '/logos/google-pay.svg' },
  { name: 'PhonePe', src: '/logos/phonepe.svg' },
  { name: 'Paytm', src: '/logos/paytm.svg' },
  { name: 'BHIM', src: '/logos/bhim.svg' },
  { name: 'Amazon Pay', src: '/logos/amazon-pay.svg' },
  { name: 'WhatsApp', src: '/logos/whatsapp.svg' },
  { name: 'CRED', src: '/logos/cred.svg' },
  { name: 'Aditya Birla Capital', src: '/logos/aditya-birla-capital.svg' },
  { name: 'Airtel Payments Bank', src: '/logos/airtel-payments-bank.svg' },
  { name: 'AU Small Finance Bank', src: '/logos/au-small-finance-bank.svg' },
  { name: 'Axis Bank', src: '/logos/axis-bank.svg' },
  { name: 'Bajaj Finserv', src: '/logos/bajaj-finserv.svg' },
  { name: 'Bank of Baroda', src: '/logos/bank-of-baroda.svg' },
  { name: 'Bank of India', src: '/logos/bank-of-india.svg' },
  { name: 'Bank of Maharashtra', src: '/logos/bank-of-maharashtra.svg' },
  { name: 'Canara Bank', src: '/logos/canara-bank.svg' },
  { name: 'Central Bank of India', src: '/logos/central-bank-of-india.svg' },
  { name: 'Citi Bank', src: '/logos/citi-bank.svg' },
  { name: 'DBS digibank', src: '/logos/dbs-digibank.svg' },
  { name: 'Deutsche Bank', src: '/logos/deutsche-bank.svg' },
  { name: 'Dhani', src: '/logos/dhani.svg' },
  { name: 'DigiKhata', src: '/logos/digikhata.svg' },
  { name: 'Equitas Small Finance Bank', src: '/logos/equitas-small-finance-bank.svg' },
  { name: 'FamPay', src: '/logos/fampay.svg' },
  { name: 'Federal Bank', src: '/logos/federal-bank.svg' },
  { name: 'Fino Payments Bank', src: '/logos/fino-payments-bank.svg' },
  { name: 'Flipkart', src: '/logos/flipkart.svg' },
  { name: 'Groww', src: '/logos/groww.svg' },
  { name: 'HDFC Bank', src: '/logos/hdfc-bank.svg' },
  { name: 'HSBC', src: '/logos/hsbc.svg' },
  { name: 'ICICI Bank', src: '/logos/icici-bank.svg' },
  { name: 'IDBI Bank', src: '/logos/idbi-bank.svg' },
  { name: 'IDFC First Bank', src: '/logos/idfc-first-bank.svg' },
  { name: 'India Post Payments Bank', src: '/logos/india-post-payments-bank.svg' },
  { name: 'Indian Bank', src: '/logos/indian-bank.svg' },
  { name: 'Indian Overseas Bank', src: '/logos/indian-overseas-bank.svg' },
  { name: 'IndusInd Bank', src: '/logos/indusind-bank.svg' },
  { name: 'Jammu & Kashmir Bank', src: '/logos/jammu-and-kashmir-bank.svg' },
  { name: 'Jio Payments Bank', src: '/logos/jio-payments-bank.svg' },
  { name: 'Jupiter', src: '/logos/jupiter.svg' },
  { name: 'Karnataka Bank', src: '/logos/karnataka-bank.svg' },
  { name: 'Kiwi', src: '/logos/kiwi.svg' },
  { name: 'Kotak Mahindra Bank', src: '/logos/kotak-mahindra-bank.svg' },
  { name: 'Karur Vysya Bank', src: '/logos/karur-vysya-bank.svg' },
  { name: 'MakeMyTrip', src: '/logos/makemytrip.svg' },
  { name: 'MobiKwik', src: '/logos/mobikwik.svg' },
  { name: 'Navi', src: '/logos/navi.svg' },
  { name: 'Niyo', src: '/logos/niyo.svg' },
  { name: 'NSDL Payments Bank', src: '/logos/nsdl-payments-bank.svg' },
  { name: 'OmniCard', src: '/logos/omnicard.svg' },
  { name: 'Punjab National Bank', src: '/logos/punjab-national-bank.svg' },
  { name: 'Punjab & Sind Bank', src: '/logos/punjab-sind-bank.svg' },
  { name: 'RBL Bank', src: '/logos/rbl-bank.svg' },
  { name: 'Samsung Pay', src: '/logos/samsung-pay.svg' },
  { name: 'Shriram One', src: '/logos/shriram-one.svg' },
  { name: 'slice', src: '/logos/slice.svg' },
  { name: 'South Indian Bank', src: '/logos/south-indian-bank.svg' },
  { name: 'Standard Chartered', src: '/logos/standard-chartered.svg' },
  { name: 'State Bank of India', src: '/logos/state-bank-of-india.svg' },
  { name: 'Tamilnad Mercantile Bank', src: '/logos/tamilnad-mercantile-bank.svg' },
  { name: 'Tata Neu', src: '/logos/tataneu.svg' },
  { name: 'TimePay', src: '/logos/timepay.svg' },
  { name: 'UCO Bank', src: '/logos/uco-bank.svg' },
  { name: 'UltraCash', src: '/logos/ultracash.svg' },
  { name: 'Union Bank of India', src: '/logos/union-bank.svg' },
  { name: 'Yes Bank', src: '/logos/yes-bank.svg' },
];

export function PaymentLogoStrip() {
  return (
    <section
      className="w-full bg-[#0A0A0A] px-4 sm:px-6 lg:px-8 py-6 sm:py-8 overflow-x-clip"
      aria-labelledby="echo-we-support-heading"
    >
      <div className="max-w-[1240px] mx-auto w-full min-w-0">
        <p
          id="echo-we-support-heading"
          className="font-mono-code text-[11px] font-semibold uppercase tracking-[0.14em] text-[#92978F] mb-3 m-0"
        >
          We support
        </p>

        <div
          className="echo-payment-strip w-full bg-[#171817] border border-[#343834] rounded-2xl overflow-hidden"
          style={{
            WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent)',
            maskImage: 'linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent)',
          }}
          role="region"
          aria-label="Supported payment methods"
        >
          <div className="echo-payment-track flex items-center gap-[22px] py-[16px] px-[12px] w-max">
            {PAYMENT_LOGOS.map(logo => (
              <div key={`a-${logo.src}`} className="grid place-items-center shrink-0">
                <img
                  src={logo.src}
                  alt={logo.name}
                  loading="lazy"
                  decoding="async"
                  width={56}
                  height={56}
                  className="w-[56px] h-[56px] rounded-full ring-1 ring-[#343834] object-cover block"
                />
              </div>
            ))}
            {PAYMENT_LOGOS.map(logo => (
              <div key={`b-${logo.src}`} className="grid place-items-center shrink-0" aria-hidden="true">
                <img
                  src={logo.src}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width={56}
                  height={56}
                  className="w-[56px] h-[56px] rounded-full ring-1 ring-[#343834] object-cover block"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
