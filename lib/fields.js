// Single source of truth for the funding application.
// - The /apply form posts these keys.
// - lib/ghl.js maps each key to a GHL contact field: `std` = built-in contact field,
//   `ghl` = custom field name (created in the sub-account if missing) + `aliases` it will match first
//   (aliases are the names used in the Fundara snapshot, so existing sub-accounts map with no setup).
// - lib/pdf.js prints each key onto the BizFuel paper application.
// Never logged, never stored in the site database (SSNs / DOB / EIN live only in GHL + the PDF).

const F = (key, label, opts = {}) => ({ key, label, ...opts });

const FIELDS = [
  // ---- Business ----
  F('business_legal_name', 'Business Legal Name', { required: true, std: 'companyName', ghl: 'Legal Entity Name', aliases: ['Business Legal Name', 'Legal Business Name', 'Company Legal Name'] }),
  F('dba', 'Doing Business As (DBA)', { ghl: 'DBA', aliases: ['Doing Business As'] }),
  F('state_of_registration', 'State of Business Registration', { required: true, ghl: 'State of Incorporation', aliases: ['State of Business Registration', 'State of Formation', 'State of Registration'] }),
  F('legal_entity', 'Legal Entity', { required: true, ghl: 'Legal Entity Type', aliases: ['Legal Business Type', 'Entity Type', 'Legal Entity'] }),
  F('federal_tax_id', 'Federal Tax ID (EIN)', { required: true, ghl: 'Federal Tax ID (EIN)', aliases: ['EIN', 'Business Tax ID', 'Federal ID', 'Federal Tax ID'], sensitive: true }),
  F('business_start_date', 'Business Start Date', { required: true, ghl: 'Business Start Date', aliases: ['Date Business Started', 'Business Inception Date'], type: 'date' }),
  F('business_address', 'Physical Address', { required: true, ghl: 'Business Address', aliases: ['Physical Address', 'Business Street Address'] }),
  F('business_city', 'City', { required: true, ghl: 'Business City' }),
  F('business_state', 'State', { required: true, ghl: 'Business State' }),
  F('business_zip', 'Zip', { required: true, ghl: 'Business Zip', aliases: ['Business Zip Code', 'Business Postal Code'] }),
  F('mailing_address', 'Mailing Address', { ghl: 'Mailing Address' }),
  F('mailing_city', 'Mailing City', { ghl: 'Mailing City' }),
  F('mailing_state', 'Mailing State', { ghl: 'Mailing State' }),
  F('mailing_zip', 'Mailing Zip', { ghl: 'Mailing Zip' }),
  F('staffed_by', 'Staffed By (number of employees)', { ghl: 'Staffed By', aliases: ['Number of Employees', 'Employees'] }),
  F('business_phone', 'Business Phone', { required: true, ghl: 'Business Phone' }),
  F('business_email', 'Business Email Address', { ghl: 'Business Email', aliases: ['Business Email Address'] }),
  F('company_website', 'Company Website', { std: 'website' }),

  // ---- Business information ----
  F('business_description', 'Business Description', { required: true, ghl: 'Business Description', aliases: ['Type of Business', 'Nature of Business'] }),
  F('open_bankruptcy', 'Open Bankruptcy?', { required: true, ghl: 'Open Bankruptcy', aliases: ['Open Bankruptcy?', 'Bankruptcy', 'Any Open Bankruptcies?'] }),
  F('rent_or_own', 'Rent / Mortgage / Owned', { required: true, ghl: 'Do You Rent Or Own Your Business Space', aliases: ['Rent or Own', 'Rent/Mortgage/Owned', 'Rent or Own Business Location'] }),
  F('monthly_rent', 'Monthly Rent or Mortgage Payment', { ghl: 'Monthly Rent or Mortgage Payment', aliases: ['Monthly Rent', 'Rent Amount', 'Monthly Rent/Mortgage'], type: 'money' }),
  F('landlord_contact', 'Landlord Contact Info (Name/Number)', { ghl: 'Landlord Contact Info', aliases: ['Landlord Name/Number', 'Landlord / Mortgage Holder', 'Landlord Contact'] }),

  // ---- Owner 1 ----
  F('owner_name', 'Full Legal Name', { required: true, std: 'name' }),
  F('owner_ownership', 'Percentage of Ownership', { required: true, ghl: 'Ownership %', aliases: ['Owner Ownership %', 'Ownership Percentage', '% of Ownership', 'Ownership%'], type: 'percent' }),
  F('owner_business_address', 'Business Address', { ghl: 'Owner Business Address' }),
  F('owner_home_address', 'Home Address', { required: true, std: 'address1' }),
  F('owner_city', 'City', { required: true, std: 'city' }),
  F('owner_state', 'State', { required: true, std: 'state' }),
  F('owner_zip', 'Zip', { required: true, std: 'postalCode' }),
  F('owner_dob', 'Date of Birth', { required: true, std: 'dateOfBirth', type: 'date', sensitive: true }),
  F('owner_ssn', 'Social Security Number', { required: true, ghl: 'SSN', aliases: ['Social Security Number', 'Social Security #', 'Owner SSN'], sensitive: true }),
  F('owner_contact_info', 'Contact Information (other phone / best time to reach)', { ghl: 'Owner Contact Info', aliases: ['Contact Information', 'Best Time to Contact'] }),
  F('owner_cell', 'Cell Phone', { required: true, std: 'phone' }),
  F('owner_email', 'Email Address', { required: true, std: 'email' }),

  // ---- Owner 2 (optional) ----
  F('partner_name', 'Full Legal Name', { ghl: 'Partner Name', aliases: ['Second Owner Name', '2nd Owner Name', 'Partner Full Name'] }),
  F('partner_ownership', 'Percentage of Ownership', { ghl: 'Partner Ownership %', aliases: ['Second Owner Ownership %', 'Partner Ownership'], type: 'percent' }),
  F('partner_business_address', 'Business Address', { ghl: 'Partner Business Address' }),
  F('partner_home_address', 'Home Address', { ghl: 'Partner Address', aliases: ['Partner Home Address', 'Second Owner Address'] }),
  F('partner_city', 'City', { ghl: 'Partner City' }),
  F('partner_state', 'State', { ghl: 'Partner State' }),
  F('partner_zip', 'Zip', { ghl: 'Partner Zip', aliases: ['Partner Zip Code'] }),
  F('partner_dob', 'Date of Birth', { ghl: 'Partner Date of Birth', aliases: ['Partner DOB'], type: 'date', sensitive: true }),
  F('partner_ssn', 'Social Security Number', { ghl: 'Partner SSN', aliases: ['2nd Applicant SSN#', 'Second Owner SSN'], sensitive: true }),
  F('partner_contact_info', 'Contact Information', { ghl: 'Partner Contact Info' }),
  F('partner_cell', 'Cell Phone', { ghl: 'Partner Phone', aliases: ['Partner Mobile', 'Partner Cell Phone'] }),
  F('partner_email', 'Email Address', { ghl: 'Partner Email', aliases: ['Partner Email Address'] }),

  // ---- Funding ----
  F('use_of_funds', 'What is the capital being requested for?', { required: true, ghl: 'Use of Funds', aliases: ['What is the Capital being requested for?', 'Purpose of Funds'] }),
  F('requested_amount', 'Requested Advance Amount', { required: true, ghl: 'Loan Amount Requested', aliases: ['Requested Advance Amount', 'Requested Amount', 'Funding Amount Requested', 'Amount Requested'], type: 'money' }),
  F('gross_annual_sales', 'Gross Annual Sales (Previous Year’s Tax Return)', { required: true, ghl: 'Gross Annual Sales', aliases: ['Annual Revenue', 'Gross Annual Revenue', 'Annual Gross Sales'], type: 'money' }),
  F('monthly_revenue', 'Average Monthly Revenue (last 3 months)', { required: true, ghl: 'Monthly Gross Revenue', aliases: ['Monthly Revenue', 'Gross Sales', 'Average Monthly Revenue'], type: 'money' }),

  // ---- Signatures ----
  F('signature_date', 'Date', { ghl: 'Signature Date', aliases: ['Date of Signature', 'Date of Signing'], type: 'date' }),
  F('signer_name', 'Applicant typed name', {}),
  F('co_signer_name', 'Co-applicant typed name', {}),
];

const BY_KEY = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

const ENTITY_TYPES = ['Sole Proprietorship', 'LLC', 'Corporation', 'S-Corporation', 'Partnership', 'Non-Profit', 'Other'];
const US_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');

module.exports = { FIELDS, BY_KEY, ENTITY_TYPES, US_STATES };
