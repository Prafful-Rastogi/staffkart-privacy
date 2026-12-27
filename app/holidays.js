/*
 * holidays.js — the year's holidays, for the owner to pick closed days from. Also the website's holiday list.
 * From the Government of India's memo for 2027 (DoPT, July 2026):
 * https://dopt.gov.in/static/uploads/2026/08/2ffd159748162a48c025f7e6ca5807d5.pdf
 * moon: the date can move with the moon. more: from its second list, which offices choose from.
 * Each year's memo comes out in summer: add the year here.
 */
window.Holidays = {
  2027: [
    { d: '2027-01-01', en: 'New Year’s Day', hi: 'नया साल', more: true },
    { d: '2027-01-14', en: 'Makar Sankranti', hi: 'मकर संक्रांति', more: true },
    { d: '2027-01-15', en: 'Pongal', hi: 'पोंगल', more: true },
    { d: '2027-01-26', en: 'Republic Day', hi: 'गणतंत्र दिवस' },
    { d: '2027-02-11', en: 'Basant Panchami', hi: 'बसंत पंचमी', more: true },
    { d: '2027-03-06', en: 'Maha Shivratri', hi: 'महाशिवरात्रि', more: true },
    { d: '2027-03-10', en: 'Id-ul-Fitr', hi: 'ईद-उल-फ़ित्र', moon: true },
    { d: '2027-03-22', en: 'Holika Dahan', hi: 'होलिका दहन', more: true },
    { d: '2027-03-23', en: 'Holi', hi: 'होली' },
    { d: '2027-03-26', en: 'Good Friday', hi: 'गुड फ़्राइडे' },
    { d: '2027-04-14', en: 'Vaisakhi', hi: 'बैसाखी', more: true },
    { d: '2027-04-15', en: 'Ram Navami', hi: 'राम नवमी' },
    { d: '2027-04-19', en: 'Mahavir Jayanti', hi: 'महावीर जयंती' },
    { d: '2027-05-17', en: 'Id-ul-Zuha (Bakrid)', hi: 'ईद-उल-अज़हा (बकरीद)', moon: true },
    { d: '2027-05-20', en: 'Buddha Purnima', hi: 'बुद्ध पूर्णिमा' },
    { d: '2027-06-16', en: 'Muharram', hi: 'मुहर्रम', moon: true },
    { d: '2027-07-05', en: 'Rath Yatra', hi: 'रथ यात्रा', more: true },
    { d: '2027-08-15', en: 'Independence Day', hi: 'स्वतंत्रता दिवस' },
    { d: '2027-08-15', en: 'Id-e-Milad', hi: 'ईद-ए-मिलाद', moon: true },
    { d: '2027-08-17', en: 'Raksha Bandhan', hi: 'रक्षा बंधन', more: true },
    { d: '2027-08-25', en: 'Janmashtami', hi: 'जन्माष्टमी' },
    { d: '2027-09-04', en: 'Ganesh Chaturthi', hi: 'गणेश चतुर्थी', more: true },
    { d: '2027-09-12', en: 'Onam', hi: 'ओणम', more: true },
    { d: '2027-10-02', en: 'Gandhi Jayanti', hi: 'गांधी जयंती' },
    { d: '2027-10-09', en: 'Dussehra', hi: 'दशहरा' },
    { d: '2027-10-18', en: 'Karva Chauth', hi: 'करवा चौथ', more: true },
    { d: '2027-10-29', en: 'Diwali', hi: 'दिवाली' },
    { d: '2027-10-30', en: 'Govardhan Puja', hi: 'गोवर्धन पूजा', more: true },
    { d: '2027-10-31', en: 'Bhai Dooj', hi: 'भाई दूज', more: true },
    { d: '2027-11-04', en: 'Chhath Puja', hi: 'छठ पूजा', more: true },
    { d: '2027-11-14', en: 'Guru Nanak Jayanti', hi: 'गुरु नानक जयंती' },
    { d: '2027-12-25', en: 'Christmas', hi: 'क्रिसमस' }
  ]
};
