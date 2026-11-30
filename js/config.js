// ============================================================================
// MEETZA GLOBAL CONFIGURATION
// FILE: js/config.js
// ============================================================================

window.MEETZA_CONFIG = {
  APP_NAME: 'MEETZA',
  TAGLINE: 'Meet people. Make connections. Find your person.',
  MIN_AGE: 18,
  MAX_PHOTOS: 6,
  
  // --------------------------------------------------------------------------
  // 1. SUPABASE PUBLIC CONFIGURATION (Edit these two lines!)
  // Find these in Supabase Dashboard -> Project Settings -> API
  // NEVER paste your secret "service_role" key into any frontend file!
  // --------------------------------------------------------------------------
  SUPABASE_URL: 'https://objarjpkxslbmwlfamdy.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9iamFyanBreHNsYm13bGZhbWR5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5NDQzMzgsImV4cCI6MjExMTUyMDMzOH0.v9Xzhieb62ZadHbg2acYWl-GV0Xf_XAzy5JpygFZpCY',
  
  // --------------------------------------------------------------------------
  // 2. SUBSCRIPTION & REFERRAL SETTINGS
  // --------------------------------------------------------------------------
  PREMIUM: {
    PRICE_UGX: 15000,
    CURRENCY: 'UGX',
    DURATION_DAYS: 45,
    TRIAL_DAYS: 7,
    REFERRALS_REQUIRED_FOR_REWARD: 5,
    SUPPORTED_FUTURE_GATEWAYS: ['Flutterwave', 'Pesapal'],
    FUTURE_METHODS: ['MTN Mobile Money', 'Airtel Money', 'Visa', 'Mastercard', 'PayPal']
  },
  
  // --------------------------------------------------------------------------
  // 3. CREATOR / FOUNDER CONFIGURATION (Edit your personal links here!)
  // Leave any unused link empty ('') and the UI will handle it gracefully.
  // --------------------------------------------------------------------------
  CREATOR: {
    NAME: 'Meetza Founder', // Replace with your name
    TITLE: 'Founder & Creator of Meetza',
    PHOTO_PATH: './assets/image2.jpg',
    BIO: 'Passionate builder and innovator from Uganda creating safe, meaningful, and modern digital spaces for people across East Africa and the world to connect.',
    WHATSAPP_NUMBER: '256700000000', // Digits only with country code (e.g. 2567XXXXXXXX)
    WHATSAPP_DEFAULT_TEXT: 'Hello! I am reaching out from the Meetza app.',
    EMAIL: 'your-email@example.com',
    FACEBOOK_URL: 'https://facebook.com/your-profile',
    TIKTOK_URL: 'https://tiktok.com/@your-handle',
    INSTAGRAM_URL: 'https://instagram.com/your-handle',
    PORTFOLIO_URL: 'https://your-portfolio-link.com'
  },
  
  // --------------------------------------------------------------------------
  // 4. COUNTRIES & CONTINENTS (Uganda & East Africa prioritized)
  // --------------------------------------------------------------------------
  COUNTRIES: [
    { name: 'Uganda', continent: 'Africa' },
    { name: 'Kenya', continent: 'Africa' },
    { name: 'Tanzania', continent: 'Africa' },
    { name: 'Rwanda', continent: 'Africa' },
    { name: 'South Sudan', continent: 'Africa' },
    { name: 'Burundi', continent: 'Africa' },
    { name: 'DR Congo', continent: 'Africa' },
    { name: 'Ethiopia', continent: 'Africa' },
    { name: 'Nigeria', continent: 'Africa' },
    { name: 'South Africa', continent: 'Africa' },
    { name: 'Ghana', continent: 'Africa' },
    { name: 'United Kingdom', continent: 'Europe' },
    { name: 'United States', continent: 'North America' },
    { name: 'Canada', continent: 'North America' },
    { name: 'United Arab Emirates', continent: 'Asia' },
    { name: 'Germany', continent: 'Europe' },
    { name: 'Australia', continent: 'Oceania' },
    { name: 'Other', continent: 'International' }
  ]
};