// The extension's "Fill this form": the form reader and filler (extension/autofill.js) injected into made-up
// application pages in a headless Edge or Chrome, the record and My details rules (extension/records.js) on their
// own, and the real panel (popup.html + popup.js + fill-panel.js) and options page rendered with a stand-in for the
// browser's extension API. The extension itself cannot be loaded in the headless browser, so `chrome.*` is faked:
// what that hides is listed in extension/README.md.
//
// Every page here is written in this file and served from 127.0.0.1. The browser refuses every other request
// (the CAPTCHA frames point at real CAPTCHA hosts by address only: they are refused, never loaded).
//
//   node tests/autofill.test.mjs            (screenshots go to a temporary folder named at the end)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recorder, openBrowser, sleep, APP } from './lib.mjs';
import { formAgent } from '../extension/autofill.js';
import { KINDS, STORABLE, FORM_VOCAB, secretElsewhere, isCvBox } from '../extension/vocab.js';
import { FORMS, questions, wrong } from './form-langs.mjs';
import { COUNTRY_NAMES } from '../public/countries.mjs';
import { cleanDetails, cleanUrl, jobKey, upsertApplication, fieldRecord, appText, appJson, rememberOffers, looksSecret, fromProfile, withProfile, followProfile } from '../extension/records.js';

const { check, note, done } = recorder('Extension: Fill this form (headless browser, made-up forms)');
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'lookout-autofill-shots-'));
const EXT = path.join(APP, 'extension');

// ------------------------------------------------------------------ the details used everywhere (made up)
const ME = {
  firstName: 'Asha', lastName: 'Verma', email: 'asha.verma@example.com', phoneCountryCode: '+91', phone: '98765 43210',
  addressLine1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', postalCode: '560001', country: 'India',
  linkedin: 'https://www.linkedin.com/in/asha-example', github: 'https://github.com/asha-example', portfolio: 'https://asha.example',
  currentCompany: 'Quillfeather Labs', currentTitle: 'Software Engineer', yearsExp: '3', expectedSalary: '24 LPA',
  workCountries: 'India, United States', relocate: 'Yes', degree: 'Bachelor’s', school: 'Example Institute of Technology', fieldOfStudy: 'Computer Science', gradYear: '2022',
  skills: 'Python, SQL, Docker', howHeard: 'LinkedIn', preferredName: 'Asha',
};
// things that must never reach a form even if they were somehow passed in
const POISON = { password: 'hunter2-never', govId: 'X1234567-never', otp: '424242', card: '4111 1111 1111 1111', dob: '1990-01-01', gender: 'Woman' };

// ------------------------------------------------------------------ made-up pages
const COUNTERS = `<script>
window.__clicks = { submit: 0, next: 0, agree: 0, other: 0 };
document.addEventListener('submit', function (e) { e.preventDefault(); window.__clicks.submit++; }, true);
document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('button, input[type=submit], a'); if (!b) return; var t = (b.textContent || b.value || '').toLowerCase(); if (/submit|apply|send/.test(t)) window.__clicks.submit++; else if (/next|continue/.test(t)) window.__clicks.next++; }, true);
function nativeSet(el, v) { Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(el, v); }
window.__chosen = {};
</script>`;
const page = (title, body, extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font:14px/1.4 system-ui,sans-serif;margin:24px;max-width:640px;color:#222} label{display:block;margin:10px 0 2px} input,select,textarea{font:inherit;padding:4px 6px;min-width:260px} fieldset{margin:10px 0;border:1px solid #ccc} .select-shell{position:relative;min-width:260px;border:1px solid #bbb;padding:4px} .select__menu{position:absolute;z-index:5;background:#fff;border:1px solid #888;left:0;right:0;top:100%} .select__option{padding:3px 6px;cursor:pointer} [role=listbox]{background:#fff;border:1px solid #888;margin:0;padding:0;list-style:none} [role=option]{padding:3px 6px}</style>${COUNTERS}</head><body>${body}${extra}</body></html>`;

// a react-select stand-in: a text input inside a "control", a menu of role=option divs that opens on mousedown or typing
const SELECT_JS = `<script>
function mkSelect(id, options, opts) {
  opts = opts || {}; var input = document.getElementById(id); var shell = input.closest('.select-shell'); var control = shell.querySelector('.select__control');
  var single = shell.querySelector('.select__single-value'), ph = shell.querySelector('.select__placeholder'); var menu = null;
  function open(list) { close(); menu = document.createElement('div'); menu.className = 'select__menu'; var ml = document.createElement('div'); ml.className = 'select__menu-list'; ml.setAttribute('role', 'listbox'); ml.id = id + '-listbox';
    list.forEach(function (t, i) { var o = document.createElement('div'); o.className = 'select__option'; o.setAttribute('role', 'option'); o.id = 'react-select-' + id + '-option-' + i; o.textContent = t; o.addEventListener('click', function () { choose(t); }); ml.appendChild(o); });
    menu.appendChild(ml); shell.appendChild(menu); input.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-controls', ml.id); }
  function close() { if (menu) menu.remove(); menu = null; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-controls'); }
  function choose(t) { single.textContent = t; if (ph) ph.textContent = ''; nativeSet(input, ''); close(); window.__chosen[id] = t; }
  control.addEventListener('mousedown', function () { if (!opts.async) open(options); });
  input.addEventListener('input', function () { var q = input.value.toLowerCase(); var hit = options.filter(function (t) { return t.toLowerCase().indexOf(q) >= 0; });
    if (opts.async) { if (q.length < 2) return close(); setTimeout(function () { open(hit); }, 250); } else open(hit); });
  input.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
}
</script>`;
const rsel = (id, label, req = true, ph = 'Select...') => `<div class="field-wrapper"><div class="select"><div class="select__container"><label id="${id}-label" for="${id}" class="label select__label">${label}${req ? '<span aria-hidden="true">*</span>' : ''}</label><div class="select-shell"><div class="select__control"><div class="select__value-container"><div class="select__placeholder">${ph}</div><div class="select__single-value"></div><div class="select__input-container"><input class="select__input" id="${id}" type="text" role="combobox" aria-expanded="false" aria-haspopup="true" aria-labelledby="${id}-label" aria-required="${req}" autocomplete="off" value=""></div></div></div><input required tabindex="-1" aria-hidden="true" value="" style="opacity:0;position:absolute;width:1px"></div></div></div></div>`;

const FIX = {};
FIX.plain = page('Apply: Backend Engineer at Acme', `
<h1>Backend Engineer</h1>
<form id="app">
  <label for="fn">First name *</label><input id="fn" name="fn" required>
  <label for="ln">Last name *</label><input id="ln" name="ln" required>
  <label for="em">Email address *</label><input id="em" name="em" type="email" required>
  <label for="ph">Mobile phone</label><input id="ph" name="ph" type="tel">
  <label for="city">City</label><input id="city" name="city">
  <label for="country">Country</label><select id="country" name="country"><option value="">Select…</option><option value="US">United States of America</option><option value="IN">India</option><option value="GB">United Kingdom</option></select>
  <label for="li">LinkedIn profile</label><input id="li" name="li">
  <label for="yrs">Years of experience</label><select id="yrs" name="yrs"><option value="">Please select</option><option>0-1</option><option>1-3</option><option>3-5</option><option>5+</option></select>
  <label for="auth">Are you legally authorized to work in India?</label><select id="auth" name="auth"><option value="">Select</option><option>Yes</option><option>No</option></select>
  <fieldset><legend>Will you now or in the future require visa sponsorship? *</legend><label><input type="radio" name="spons" value="y" required> Yes</label><label><input type="radio" name="spons" value="n"> No</label></fieldset>
  <label for="cur">Current company</label><input id="cur" name="cur" value="Typed By Me">
  <label for="notice">Notice period</label><input id="notice" name="notice">
  <label for="refn">Referrer’s first name</label><input id="refn" name="refn">
  <label for="why">Why do you want to join Acme? *</label><textarea id="why" name="why" required></textarea>
  <label for="cv">Résumé / CV *</label><input id="cv" name="cv" type="file" required>
  <label for="dob">Date of birth</label><input id="dob" name="dob" type="date">
  <label for="nid">National ID number</label><input id="nid" name="nid">
  <label for="gender">Gender</label><select id="gender" name="gender"><option value="">Choose</option><option>Woman</option><option>Man</option><option>Prefer not to say</option></select>
  <label><input type="checkbox" id="agree" name="agree" required> I agree to the privacy policy and confirm the information is true and complete</label>
  <label><input type="checkbox" id="news" name="news"> Keep me updated about future opportunities</label>
  <input type="hidden" name="token" value="abc">
  <button type="button" id="next">Next</button> <button type="submit" id="submit">Submit application</button>
</form>`);

FIX.autocomplete = page('Apply', `
<h1>Apply</h1><form>
  <div><input name="f1" autocomplete="given-name"></div><div><input name="f2" autocomplete="family-name"></div>
  <div><input name="f3" autocomplete="email"></div><div><input name="f4" autocomplete="section-a tel"></div>
  <div><input name="f5" autocomplete="address-line1"></div><div><input name="f6" autocomplete="address-level2"></div>
  <div><input name="f7" autocomplete="postal-code"></div><div><input name="f8" autocomplete="country-name"></div>
  <div><input name="f9" autocomplete="organization"></div><div><input name="f10" autocomplete="url"></div>
  <div><input name="f11" autocomplete="cc-number"></div><div><input name="f12" autocomplete="bday"></div>
  <button type="submit">Send</button>
</form>`);

FIX.placeholders = page('Apply', `
<h1>Apply</h1><form>
  <input name="a" placeholder="First name"><input name="b" placeholder="Last name"><input name="c" placeholder="Email address">
  <input name="d" placeholder="Phone number"><input name="e" placeholder="LinkedIn profile URL"><input name="f" placeholder="Current company">
  <input name="g" placeholder="Expected salary (with currency)"><input name="h" placeholder="Password" type="text">
  <button type="submit">Apply</button>
</form>`);

// a controlled input: writing .value directly is ignored (as React's tracker would leave the state alone), and the
// state is written back into the box on every render; only the input event changes the state
FIX.react = page('Apply', `
<h1>Apply</h1><form>
  <label for="r1">First name</label><input id="r1" name="firstName" data-ctl>
  <label for="r2">Email</label><input id="r2" name="email" data-ctl type="email">
  <label for="r3">Years of experience</label><input id="r3" name="yoe" data-ctl type="number">
</form>`, `<script>
window.__state = {}; window.__directWrites = 0;
var P = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
function render() { document.querySelectorAll('input[data-ctl]').forEach(function (el) { P.set.call(el, window.__state[el.name] || ''); }); }
document.querySelectorAll('input[data-ctl]').forEach(function (el) {
  Object.defineProperty(el, 'value', { configurable: true, get: function () { return P.get.call(this); }, set: function () { window.__directWrites++; } });
  el.addEventListener('input', function () { window.__state[el.name] = P.get.call(el); });
  el.addEventListener('blur', function () { setTimeout(render, 0); });
});
window.__render = render;
</script>`);

FIX.choices = page('Apply', `
<h1>Apply</h1><form>
  <label for="c1">Country of residence</label><select id="c1"><option value="">Select…</option><option value="US">United States of America</option><option value="CA">Canada</option><option value="IN">INDIA (IN)</option></select>
  <label for="c2">Phone country code</label><select id="c2"><option value="">--</option><option value="1">+1 United States</option><option value="1c">+1 Canada</option><option value="44">+44 United Kingdom</option><option value="91">+91 India</option></select>
  <label for="c3">Phone number</label><input id="c3" type="tel">
  <label for="c4">Are you authorized to work in the country where this job is?</label><select id="c4"><option value="">Select</option><option>Yes, I am authorized</option><option>No, I am not authorized</option></select>
  <label for="c5">Do you require sponsorship?</label><select id="c5"><option value=""></option><option>Yes</option><option>No</option></select>
  <label for="c6">Highest degree</label><select id="c6"><option value="">Select</option><option>High School</option><option>Associate's Degree</option><option>Bachelor's Degree</option><option>Master's Degree</option><option>Doctorate</option></select>
  <label for="c7">Total years of experience</label><select id="c7"><option value="">Select</option><option>Less than 1 year</option><option>1-2 years</option><option>3-5 years</option><option>6-10 years</option><option>More than 10 years</option></select>
  <label for="c8">Graduation year</label><select id="c8"><option value="">Year</option><option>2020</option><option>2021</option><option>2022</option><option>2023</option></select>
  <fieldset><legend>Are you willing to relocate?</legend><label><input type="radio" name="rel" value="yes">Yes</label><label><input type="radio" name="rel" value="no">No</label><label><input type="radio" name="rel" value="maybe">Maybe</label></fieldset>
  <label for="c9">Title</label><select id="c9"><option value="">-</option><option>Mr</option><option>Ms</option><option>Mrs</option><option>Dr</option></select>
  <label for="c10">Graduation date</label><input id="c10" type="month">
</form>`);

// an ARIA combobox (input + listbox by aria-controls), and one whose options cannot match the saved answer
FIX.combo = page('Apply', `
<h1>Apply</h1><form>
  <label for="name">Full name</label><input id="name" name="name">
  <label for="em">Email</label><input id="em" name="em" type="email">
  <label id="cb-l" for="cb">Country</label><input id="cb" role="combobox" aria-controls="cb-list" aria-expanded="false" aria-autocomplete="list" autocomplete="off"><ul id="cb-list" role="listbox" hidden></ul>
  <label id="hh-l" for="hh">How did you hear about us?</label><input id="hh" role="combobox" aria-controls="hh-list" aria-expanded="false" autocomplete="off"><ul id="hh-list" role="listbox" hidden></ul>
  <button type="submit">Submit</button>
</form>`, `<script>
function combo(id, all) {
  var input = document.getElementById(id), list = document.getElementById(id + '-list');
  function show(items) { list.innerHTML = ''; items.forEach(function (t, i) { var li = document.createElement('li'); li.setAttribute('role', 'option'); li.id = id + '-o' + i; li.textContent = t; li.addEventListener('mousedown', function (e) { e.preventDefault(); nativeSet(input, t); input.dispatchEvent(new Event('change', { bubbles: true })); list.hidden = true; input.setAttribute('aria-expanded', 'false'); window.__chosen[id] = t; }); list.appendChild(li); }); list.hidden = !items.length; input.setAttribute('aria-expanded', String(!list.hidden)); }
  input.addEventListener('mousedown', function () { show(all); });
  input.addEventListener('input', function () { var q = input.value.toLowerCase(); show(all.filter(function (t) { return t.toLowerCase().indexOf(q) >= 0; })); });
  input.addEventListener('keydown', function (e) { if (e.key === 'Escape') { list.hidden = true; input.setAttribute('aria-expanded', 'false'); } });
}
combo('cb', ['Germany', 'India', 'Indonesia', 'United States']);
combo('hh', ['Job board', 'A friend', 'A conference']);
</script>`);

// two pages of one application: the addresses differ only by their step
FIX.step1 = page('Apply: Data Engineer (step 1 of 2)', `
<h1>Data Engineer</h1><form>
  <label for="a1">First name</label><input id="a1" name="first">
  <label for="a2">Last name</label><input id="a2" name="last">
  <label for="a3">Email</label><input id="a3" name="mail" type="email">
  <label for="a4">Phone</label><input id="a4" name="phone" type="tel">
  <a href="/f/multi/apply/acme-123/step-2">Next</a>
</form>`);
FIX.step2 = page('Apply: Data Engineer (step 2 of 2)', `
<h1>Data Engineer</h1><form>
  <label for="b1">Street address</label><input id="b1" name="street">
  <label for="b2">City</label><input id="b2" name="city">
  <label for="b3">LinkedIn URL</label><input id="b3" name="li">
  <label for="b4">Notice period</label><input id="b4" name="notice">
  <label for="b5">Are you authorised to work in this country?</label><select id="b5"><option value=""></option><option>Yes</option><option>No</option></select>
  <button type="submit">Submit application</button>
</form>`);

FIX.login = page('Sign in', `
<h1>Sign in to apply</h1><form>
  <label for="u">Email</label><input id="u" type="email" autocomplete="username">
  <label for="p">Password</label><input id="p" type="password" value="secret-pass-in-page">
  <button type="submit">Sign in</button>
</form>`);
FIX.code = page('Verify', `<h1>Check your email</h1><form><label for="otp">Verification code</label><input id="otp" autocomplete="one-time-code"><button>Verify</button></form>`);
// CAPTCHA pages: frames point at real challenge hosts by address only (the test browser refuses them)
FIX.challenge = page('Just a moment...', `<h1>Verify you are human</h1><p>Complete the check below to continue.</p><iframe src="https://challenge.madeup-captcha.test/box" title="Widget containing a security challenge" width="300" height="80"></iframe>`);
FIX.recaptcha = page('Apply', `<h1>Apply</h1><form><label for="e">Email</label><input id="e" type="email"><div class="g-recaptcha" data-sitekey="x"><iframe src="https://www.google.com/recaptcha/api2/anchor?k=x&size=normal" width="304" height="78" title="reCAPTCHA"></iframe></div></form>`);
FIX.turnstile = page('Apply', `<h1>Apply</h1><form><label for="e">Email</label><input id="e" type="email"><div class="cf-turnstile"><iframe src="https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/if/ov2/av0/x" width="300" height="65"></iframe></div></form>`);
FIX.inform = page('Apply', `<h1>Apply</h1><form>
  <label for="a">First name</label><input id="a"><label for="b">Last name</label><input id="b"><label for="c">Email</label><input id="c" type="email"><label for="d">Phone</label><input id="d" type="tel">
  <div class="h-captcha" data-sitekey="x"><iframe src="https://newassets.hcaptcha.com/captcha/v1/x/static/hcaptcha.html#frame=checkbox" width="303" height="78"></iframe></div>
  <div class="grecaptcha-badge"><iframe src="https://www.google.com/recaptcha/api2/anchor?k=x&size=invisible" width="256" height="60"></iframe></div>
  <button type="submit">Submit</button></form>`);
FIX.badge = page('Apply', `<h1>Apply</h1><form><label for="a">First name</label><input id="a"><label for="b">Last name</label><input id="b"><label for="c">Email</label><input id="c" type="email">
  <div class="grecaptcha-badge" style="width:256px;height:60px"><iframe src="https://www.google.com/recaptcha/api2/anchor?k=x&size=invisible" width="256" height="60"></iframe></div></form>`);
FIX.embed = page('Careers at Acme', `<h1>Careers</h1><p>Apply below.</p><iframe src="https://job-boards.greenhouse.example/embed/job_app?for=acme&token=123" width="700" height="600"></iframe>`);

// ---- structural stand-ins for careers systems, written from their public application pages' markup
// Greenhouse (job-boards.greenhouse.io): labelled inputs with autocomplete, react-select comboboxes, a phone
// fieldset whose "Country" is the dial code, file groups labelled by aria-labelledby, custom questions by id
FIX.greenhouse = page('Job Application for Software Engineer at Acme', `
<h1>Software Engineer</h1>
<form method="get" id="application-form" class="application--form"><div class="application--questions">
<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper"><label id="first_name-label" for="first_name" class="label label">First Name<span aria-hidden="true">*</span></label><input id="first_name" class="input input__single-line" aria-label="First Name" aria-required="true" type="text" maxlength="255" autocomplete="given-name" value=""></div></div></div>
<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper"><label id="last_name-label" for="last_name" class="label label">Last Name<span aria-hidden="true">*</span></label><input id="last_name" class="input input__single-line" aria-label="Last Name" aria-required="true" type="text" maxlength="255" autocomplete="family-name" value=""></div></div></div>
<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper"><label id="preferred_name-label" for="preferred_name" class="label label">Preferred First Name</label><input id="preferred_name" class="input input__single-line" aria-label="Preferred First Name" aria-required="false" type="text" maxlength="255" value=""></div></div></div>
<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper"><label id="email-label" for="email" class="label label">Email<span aria-hidden="true">*</span></label><input id="email" class="input input__single-line" aria-label="Email" aria-required="true" type="text" maxlength="255" autocomplete="email" value=""></div></div></div>
<div><fieldset class="phone-input"><legend class="visually-hidden" style="position:absolute;clip:rect(1px,1px,1px,1px)">Phone</legend><div class="phone-input__country">${rsel('country', 'Country')}</div>
<div class="phone-input__phone"><div class="text-input-wrapper"><div class="input-wrapper"><label id="phone-label" for="phone" class="label label">Phone<span aria-hidden="true">*</span></label><input id="phone" class="input input__single-line" aria-label="Phone" aria-required="true" type="tel" maxlength="255"></div></div></div></fieldset></div>
${rsel('candidate-location', 'Location (City)', true, '')}
<div class="field-wrapper"><div role="group" aria-labelledby="upload-label-resume" aria-required="true" class="file-upload"><div id="upload-label-resume" class="label upload-label">Resume/CV<span class="required">*</span></div><div class="file-upload__wrapper"><div class="button-container"><button type="button" class="btn btn--pill">Attach</button><label style="position:absolute;clip:rect(1px,1px,1px,1px)" for="resume">Attach</label><input id="resume" style="position:absolute;clip:rect(1px,1px,1px,1px);width:1px;height:1px" type="file"></div></div></div></div>
<div class="field-wrapper"><div role="group" aria-labelledby="upload-label-cover_letter" aria-required="false" class="file-upload"><div id="upload-label-cover_letter" class="label upload-label">Cover Letter</div><div class="file-upload__wrapper"><div class="button-container"><button type="button" class="btn btn--pill">Attach</button><label style="position:absolute;clip:rect(1px,1px,1px,1px)" for="cover_letter">Attach</label><input id="cover_letter" style="position:absolute;clip:rect(1px,1px,1px,1px);width:1px;height:1px" type="file"></div></div></div></div>
</div><div class="application--questions"><hr>
<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper"><label id="question_1-label" for="question_1" class="label label">LinkedIn Profile</label><input id="question_1" class="input input__single-line" aria-label="LinkedIn Profile" aria-required="false" type="text" maxlength="255" value=""></div></div></div>
<div class="field-wrapper field-wrapper--multiline"><div class="text-input-wrapper"><div class="input-wrapper input-wrapper__multi-line"><label id="question_2-label" for="question_2" class="label label">Why have you chosen to apply to Acme?<span aria-hidden="true">*</span></label><textarea id="question_2" class="input input__multi-line" aria-label="Why have you chosen to apply to Acme?" aria-required="true" rows="4"></textarea></div></div></div>
<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper"><label id="question_3-label" for="question_3" class="label label">What city are you based? Are you willing to come to the office 2 x a week? <span aria-hidden="true">*</span></label><input id="question_3" class="input input__single-line" aria-required="true" type="text" maxlength="255" value=""></div></div></div>
${rsel('question_4', 'How many years of post-graduate work experience do you have? ')}
${rsel('question_5', 'Are you fluent in both Spanish &amp; English (oral and written)? ')}
<div class="field-wrapper"><fieldset class="checkbox" id="question_6[]" aria-required="true"><legend class="label checkbox__description">Before submitting your application please review the points below: <span class="required">*</span></legend><div class="checkbox__wrapper"><div class="checkbox__input"><input required type="checkbox" id="question_6[]_1" name="question_6[]" value="1"></div><label for="question_6[]_1">I acknowledge receipt of the Acme Candidate Data Privacy Notice</label></div></fieldset></div>
${rsel('question_7', 'Gender')}
${rsel('question_8', 'Are you legally authorized to work in the country where the job is located? ')}
</div><button type="submit" class="btn btn--rounded">Submit application</button></form>`, `${SELECT_JS}<script>
mkSelect('country', ['India +91', 'United States +1', 'Canada +1', 'United Kingdom +44']);
mkSelect('candidate-location', ['Bengaluru, Karnataka, India', 'Bengaluru Rural, Karnataka, India', 'Bengal, Bihar, India'], { async: true });
mkSelect('question_4', ['0-2 years', '3-5 years', '6-9 years', '10+ years']);
mkSelect('question_5', ['Yes', 'No']);
mkSelect('question_7', ['Female', 'Male', 'Non-binary', 'I don’t wish to answer']);
mkSelect('question_8', ['Yes', 'No']);
</script>`);

// Lever (jobs.lever.co/…/apply): wrapping labels with .application-label, urls[...] names, custom cards with
// checkbox groups, radios and textareas, an invisible hCaptcha div, a type=button Submit
FIX.lever = page('Acme - Backend Engineer', `
<form id="application-form" enctype="multipart/form-data" method="POST"><div class="section page-centered application-form"><h4>Submit your application</h4><ul>
<li class="application-question resume"><label><div class="application-label">Resume/CV <span class="required">✱</span></div><div class="application-field"><a href="#" class="postings-btn template-btn-utility visible-resume-upload"><span class="default-label">ATTACH RESUME/CV</span><input class="application-file-input invisible-resume-upload" data-qa="input-resume" id="resume-upload-input" name="resume" tabindex="-1" type="file" style="opacity:0;width:120px"></a></div></label></li>
<li class="application-question"><label><div class="application-label">Full name<span class="required">✱</span></div><div class="application-field"><input type="text" data-qa="name-input" name="name" required></div></label></li>
<li class="application-question"><label><div class="application-label">Email<span class="required">✱</span></div><div class="application-field"><input name="email" data-qa="email-input" type="email" required></div></label></li>
<li class="application-question"><label><div class="application-label">Phone </div><div class="application-field"><input type="text" data-qa="phone-input" name="phone"></div></label></li>
<li class="application-question" data-qa="structured-contact-location-question"><label><div class="application-label">Current location <span class="required">✱</span></div><div class="application-field"><input class="location-input" data-qa="location-input" id="location-input" type="text" maxlength="100" name="location" required><input id="selected-location" type="hidden" name="selectedLocation"><div class="dropdown-container"><div class="dropdown-results"></div><div class="dropdown-no-results" style="display:none">No location found. Try entering a different location</div></div></div></label></li>
<li class="application-question"><label><div class="application-label">Current company </div><div class="application-field"><input type="text" data-qa="org-input" name="org"></div></label></li>
</ul></div>
<div class="section page-centered application-form"><h4>Links</h4><ul>
<li class="application-question"><label><div class="application-label">LinkedIn URL</div><div class="application-field"><input type="text" name="urls[LinkedIn]"></div></label></li>
<li class="application-question"><label><div class="application-label">GitHub URL</div><div class="application-field"><input type="text" name="urls[GitHub]"></div></label></li>
<li class="application-question"><label><div class="application-label">Portfolio URL</div><div class="application-field"><input type="text" name="urls[Portfolio]"></div></label></li>
</ul></div>
<div class="section page-centered application-form" data-qa="additional-cards"><h4 data-qa="card-name">Supplementary Questions</h4><ul>
<li class="application-question custom-question"><div><div class="application-label full-width multiple-select"><div class="text">Language Skill(s) (Check all that apply)<span class="required">✱</span></div></div><div class="application-field full-width required-field"><ul data-qa="checkboxes"><li><label><input type="checkbox" name="cards[c1][field0]" value="English (ENG)"><span class="application-answer-alternative">English (ENG)</span></label></li><li><label><input type="checkbox" name="cards[c1][field0]" value="Hindi (HIN)"><span class="application-answer-alternative">Hindi (HIN)</span></label></li><li><label><input type="checkbox" name="cards[c1][field0]" value="Other"><span class="application-answer-alternative">Other</span></label></li></ul></div></div></li>
<li class="application-question custom-question"><div><div class="application-label full-width text"><div class="text">Preferred Name | What would you like us to call you?</div></div><div class="application-field full-width"><input type="text" class="card-field-input" name="cards[c1][field1]"></div></div></li>
<li class="application-question custom-question"><div><div class="application-label full-width text"><div class="text">Name Pronunciation | How do you pronounce your name?</div></div><div class="application-field full-width"><input type="text" class="card-field-input" name="cards[c1][field2]"></div></div></li>
<li class="application-question custom-question"><div><div class="application-label full-width textarea"><div class="text">Why do you want to work at Acme?</div></div><div class="application-field full-width"><textarea class="card-field-input" name="cards[c2][field0]"></textarea></div></div></li>
<li class="application-question custom-question"><div><div class="application-label full-width multiple-choice"><div class="text">As part of our interview process, we may use AI notetakers. Please see our candidate privacy policy. Your decision to opt in or out will not impact your candidacy.<span class="required">✱</span></div></div><div class="application-field full-width required-field"><ul data-qa="multiple-choice"><li><label><input type="radio" name="cards[c3][field0]" value="Yes, I consent" required="required"><span class="application-answer-alternative">Yes, I consent</span></label></li><li><label><input type="radio" name="cards[c3][field0]" value="No, I do not consent" required="required"><span class="application-answer-alternative">No, I do not consent</span></label></li></ul></div></div></li>
<li class="application-question custom-question"><div><div class="application-label full-width multiple-choice"><div class="text">Are you a Singapore citizen?<span class="required">✱</span></div></div><div class="application-field full-width required-field"><ul data-qa="multiple-choice"><li><label><input type="radio" name="cards[c4][field0]" value="Yes" required="required"><span class="application-answer-alternative">Yes</span></label></li><li><label><input type="radio" name="cards[c4][field0]" value="No" required="required"><span class="application-answer-alternative">No</span></label></li></ul></div></div></li>
</ul></div>
<div class="section page-centered application-form"><label for="additional-information"><h4>Additional information</h4></label><div class="application-additional"><textarea placeholder="Add a cover letter or anything else you want to share." name="comments" id="additional-information"></textarea></div></div>
<input id="hcaptchaResponseInput" type="hidden" name="h-captcha-response" value=""><div id="h-captcha" class="h-captcha" data-sitekey="x"></div>
<div class="section page-centered application-form last-section-apply"><button id="btn-submit" type="button" class="postings-btn template-btn-submit" data-qa="btn-submit">Submit application</button></div></form>`);

// Ashby (jobs.ashbyhq.com/…/application): entries with a question-title label, _systemfield_ ids, UUID ids for
// custom questions, yes/no as two buttons, an EEO select
FIX.ashby = page('Software Engineer @ Acme', `
<h1>Software Engineer</h1><div class="ashby-application-form-container"><form>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1 _required_1" for="_systemfield_name">Name</label><input id="_systemfield_name" name="_systemfield_name" placeholder="Type here..." required type="text"></div>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1 _required_1" for="_systemfield_email">Email</label><input id="_systemfield_email" name="_systemfield_email" placeholder="hello@example.com..." required type="email"></div>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1" for="8f7a7c56-0b9e-4f0b-9a55-1b2c3d4e5f60">Phone Number</label><input id="8f7a7c56-0b9e-4f0b-9a55-1b2c3d4e5f60" name="8f7a7c56-0b9e-4f0b-9a55-1b2c3d4e5f60" placeholder="Type here..." type="tel"></div>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1 _required_1" for="_systemfield_resume">Resume</label><div class="_container_1"><button type="button" class="_button_1">Upload File</button><input id="_systemfield_resume" name="_systemfield_resume" type="file" style="display:none"></div></div>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1" for="1a2b3c4d-1111-2222-3333-444455556666">LinkedIn Profile</label><input id="1a2b3c4d-1111-2222-3333-444455556666" name="1a2b3c4d-1111-2222-3333-444455556666" placeholder="Type here..." type="text"></div>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1" for="_systemfield_location">Location</label><input id="_systemfield_location" name="_systemfield_location" placeholder="Start typing..." type="text"></div>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1 _required_1">Are you legally authorized to work in India?</label><div class="_yesno_1"><button type="button" class="_option_1">Yes</button><button type="button" class="_option_1">No</button></div></div>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1 _required_1">Will you now or in the future require visa sponsorship?</label><div class="_yesno_1"><button type="button" class="_option_1">Yes</button><button type="button" class="_option_1">No</button></div></div>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1" for="9e9e9e9e-aaaa-bbbb-cccc-dddddddddddd">Why Acme?</label><textarea id="9e9e9e9e-aaaa-bbbb-cccc-dddddddddddd" name="9e9e9e9e-aaaa-bbbb-cccc-dddddddddddd" placeholder="Type here..."></textarea></div>
<div class="ashby-application-form-field-entry _fieldEntry_1"><label class="ashby-application-form-question-title _heading_1" for="_systemfield_eeoc_gender">Gender</label><select id="_systemfield_eeoc_gender" name="_systemfield_eeoc_gender"><option value="">Select...</option><option>Female</option><option>Male</option><option>Decline to self-identify</option></select></div>
<button type="submit" class="ashby-application-form-submit-button">Submit Application</button>
</form></div>`, `<script>
document.querySelectorAll('._yesno_1').forEach(function (g) { g.querySelectorAll('button').forEach(function (b) { b.addEventListener('click', function () { g.querySelectorAll('button').forEach(function (x) { x.classList.remove('_active_1'); x.setAttribute('aria-pressed', 'false'); }); b.classList.add('_active_1'); b.setAttribute('aria-pressed', 'true'); }); }); });
</script>`);

// Workday (…myworkdayjobs.com/…/apply/applyManually): data-automation-id formField wrappers, ids like
// name--legalName--firstName, listbox buttons, multiselect search boxes, a radio fieldset, Save and Continue
const wdText = (id, name, label, req = true, type = 'text') => `<div data-automation-id="formField-${name}"><label for="${id}">${label}${req ? '<abbr title="required">*</abbr>' : ''}</label><input type="${type}" id="${id}" name="${name}" aria-required="${req}"></div>`;
const wdList = (id, name, label, req = true) => `<div data-automation-id="formField-${name}"><label for="${id}">${label}${req ? '<abbr title="required">*</abbr>' : ''}</label><button type="button" id="${id}" name="${name}" aria-haspopup="listbox" value="">Select One</button></div>`;
const wdMulti = (name, label) => `<div data-automation-id="formField-${name}"><label>${label}<abbr title="required">*</abbr></label><div data-automation-id="multiselectInputContainer"><input data-automation-id="searchBox" placeholder="Search" type="text"></div></div>`;
FIX.workday = page('Data Analyst | Apply', `
<div data-automation-id="applyFlowPage"><h2>My Information</h2>
${wdMulti('source', 'How Did You Hear About Us?')}
<fieldset data-automation-id="formField-candidateIsPreviousWorker"><legend>Have you previously worked for Acme?<abbr title="required">*</abbr></legend><input type="radio" id="pw-y" name="candidateIsPreviousWorker" value="true"><label for="pw-y">Yes</label><input type="radio" id="pw-n" name="candidateIsPreviousWorker" value="false"><label for="pw-n">No</label></fieldset>
${wdList('country--country', 'country', 'Country')}
${wdText('name--legalName--firstName', 'legalName--firstName', 'First Name')}
${wdText('name--legalName--lastName', 'legalName--lastName', 'Last Name')}
${wdText('address--addressLine1', 'addressLine1', 'Address Line 1')}
${wdText('address--city', 'city', 'City')}
${wdList('address--countryRegion', 'countryRegion', 'State')}
${wdText('address--postalCode', 'postalCode', 'Postal Code')}
${wdText('emailAddress--emailAddress', 'email', 'Email', false, 'text')}
${wdList('phoneNumber--phoneType', 'phoneType', 'Phone Device Type')}
${wdMulti('countryPhoneCode', 'Country Phone Code')}
${wdText('phoneNumber--phoneNumber', 'phoneNumber', 'Phone Number')}
<div><button type="button" data-automation-id="pageFooterBackButton">Back</button><button type="button" data-automation-id="pageFooterNextButton">Save and Continue</button></div>
</div>`, `<script>
function wdList(id, opts) { var b = document.getElementById(id); b.addEventListener('click', function () {
  var old = document.querySelector('[data-popup-for="' + id + '"]'); if (old) { old.remove(); return; }
  var ul = document.createElement('ul'); ul.setAttribute('role', 'listbox'); ul.setAttribute('data-popup-for', id); ul.style.cssText = 'position:absolute;background:#fff;border:1px solid #888;';
  opts.forEach(function (t) { var li = document.createElement('li'); li.setAttribute('role', 'option'); var d = document.createElement('div'); d.textContent = t; li.appendChild(d); li.addEventListener('click', function () { b.textContent = t; b.value = t; ul.remove(); window.__chosen[id] = t; }); ul.appendChild(li); });
  var r = b.getBoundingClientRect(); ul.style.left = r.left + 'px'; ul.style.top = (r.bottom + window.scrollY) + 'px'; document.body.appendChild(ul); }); }
wdList('country--country', ['Germany', 'India', 'United States of America']);
wdList('address--countryRegion', ['Delhi', 'Karnataka', 'Maharashtra']);
wdList('phoneNumber--phoneType', ['Landline', 'Mobile']);
document.querySelector('[data-automation-id=pageFooterNextButton]').addEventListener('click', function () { window.__clicks.next++; });
</script>`);

// ---- acting by itself (extension/autoapply.js): a Greenhouse-like one-page form with a résumé box and a required
// question; pressing its Submit shows a confirmation (or, with error, an error message and the form again). The page
// counts presses of its Submit button and notes the file it was sent with.
const autoForm = (opts = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Job Application for Software Engineer at Acme</title><style>body{font:14px/1.4 system-ui,sans-serif;margin:24px;max-width:640px} label{display:block;margin:10px 0 2px} input,textarea{font:inherit;min-width:260px}</style></head><body>
<h1>Software Engineer</h1><div id="app"><form id="application-form" class="application--form"><div class="application--questions">
<div class="field-wrapper"><label for="first_name">First Name<span>*</span></label><input id="first_name" aria-required="true" autocomplete="given-name"></div>
<div class="field-wrapper"><label for="last_name">Last Name<span>*</span></label><input id="last_name" aria-required="true" autocomplete="family-name"></div>
<div class="field-wrapper"><label for="email">Email<span>*</span></label><input id="email" aria-required="true" autocomplete="email"></div>
<div class="field-wrapper"><div role="group" aria-labelledby="upload-label-resume" aria-required="true" class="file-upload"><div id="upload-label-resume" class="label upload-label">Resume/CV<span class="required">*</span></div><button type="button">Attach</button><input id="resume" type="file" style="position:absolute;clip:rect(1px,1px,1px,1px);width:1px;height:1px"></div></div>
<div class="field-wrapper"><label for="question_1">Why do you want to work at Acme?<span>*</span></label><textarea id="question_1" aria-required="true" rows="3"></textarea></div>
</div><button type="submit" id="submit_app">Submit application</button></form></div>
<script>
window.__pressed = 0; window.__sentFile = '';
document.getElementById('submit_app').addEventListener('click', function () { window.__pressed++; });
document.getElementById('application-form').addEventListener('submit', function (e) { e.preventDefault();
  var f = document.getElementById('resume').files; window.__sentFile = f.length ? f[0].name + ':' + f[0].size : '';
  ${opts.error ? "var p = document.createElement('p'); p.className = 'error'; p.setAttribute('role', 'alert'); p.textContent = 'Phone number: enter a valid phone number'; this.prepend(p); return;" : ''}
  document.getElementById('app').innerHTML = '<div id="application_confirmation"><h2>Thank you for applying.</h2><p>Your application has been received.</p></div>'; });
</script></body></html>`;
FIX['auto-gh'] = autoForm();
FIX['auto-err'] = autoForm({ error: true });
FIX['auto-cover'] = FIX['auto-gh'].replace('<div class="field-wrapper"><div role="group" aria-labelledby="upload-label-resume"', m => `<div><label for="cover">Cover letter</label><input id="cover" type="file"></div>${m}`);
FIX['auto-cover2'] = FIX['auto-cover'].replace('<div><label for="cover">', '<div><label for="covertext">Cover letter</label><textarea id="covertext"></textarea></div><div><label for="cover">');
FIX['auto-login'] = page('Sign in', '<h1>Sign in to continue your application</h1><form><label for="u">Email</label><input id="u" type="email"><label for="pw">Password</label><input id="pw" type="password"><button type="submit">Sign in</button></form>');
FIX['auto-check'] = page('Just a moment...', '<h1>Verify you are human</h1><p>Checking your browser before you apply.</p><div class="cf-turnstile" style="width:300px;height:65px"><button type="button" onclick="window.__checkClicks++">I am human</button></div>', '<script>window.__checkClicks = 0;</script>');
// Questions that were answered wrongly before 3.1.0, in the words of real public forms (company names taken out).
// [label, what must be written ('' = left to the person), the choices when it is a list]
const YN = ['Yes', 'No'];
const TRAPS = {
  'work permission: two questions in one, or one Lookout cannot know, are left to the person': [
    ['Are you legally authorized to work in Sweden without requiring sponsorship?', '', YN], ['Do you have the legal right to work in Portugal or Spain without the need for visa sponsorship, now or in the future?', '', YN], ['Do you need a work authorization to work in France?', '', YN],
    ['Are you currently living and eligible to work in the Netherlands or Belgium?', '', YN], ['Do you have the unrestricted right to work in the United States?', '', YN], ['Does your current right to work in Australia allow you to work indefinitely (i.e., it does not require future employer sponsorship)?', '', YN],
    ['Please confirm the basis of your right to work in the country of employment:', '', ['I have the right to work on a permanent basis', 'I will require sponsorship or other immigration support']], ['What is your current work authorization status for the Netherlands?', '', ['I am an EU/EEA/Swiss citizen (no permit required)', 'I require visa sponsorship']],
    ['What is your work authorization status?', ''], ['Work Permit Validity Period', ''], ['Provide additional visa/work authorization details here:', ''], ['Please give the expiration date of your work permit', ''], ['If YES to requiring sponsorship, what is the basis of the current work authorization AND when does it expire?', ''], ['If yes, please specify the type of sponsorship required (e.g., H-1B, OPT, etc.).', '']],
  'work permission: the plain questions are answered as before': [
    ['Are you legally authorized to work in the country where this role is based?', 'Yes', YN], ['Are you legally authorized to work in the United States on a full-time basis?', 'Yes', YN], ['Will you now or in the future require visa sponsorship?', 'No', YN], ['Do you now, or will you in the future, need the company to sponser your visa or work authorisation?', 'No', YN],
    ['Will you now or in the future require sponsorship? You must be work authorized without the need for employer sponsorship.', 'No', YN], ['Will you now or in the future require any type of sponsorship for employment visa status?', 'No', YN]],
  'a choice that says more than yes or no is not picked': [
    ['Are you authorized to work in the United States?', '', ['Yes - US Citizen', 'Yes - Green Card holder', 'No']], ['Do you currently have the right to work in the Philippines?', '', ['Yes, I am a citizen', 'Yes, I have a current working visa and do not require sponsorship', 'No']], ['Are you legally authorized to work here?', '', ['Yes, with visa sponsorship', 'No']],
    ['Are you legally authorized to work in the U.S.?', 'Yes, without restriction', ['Yes, without restriction', 'Yes, with sponsorship', 'No']], ['Are you located in or willing to relocate to Canada?', '', ['Yes, I live in Canada.', 'No, but I am willing to relocate.', 'No, and I am not willing to relocate.']], ['Are you willing to relocate?', 'Yes, I am willing to relocate', ['Yes, I am willing to relocate', 'No, I am not']],
    ['Will you require sponsorship?', 'No, I will not require sponsorship', ['Yes, I will require sponsorship', 'No, I will not require sponsorship']]],
  'moving: whether you would is answered, whether you must or need help is not': [
    ['Are you willing to relocate for this position?', 'Yes', YN], ['If you do not live in Berlin, would you be willing to relocate?', 'Yes', YN], ['Are you located within a commutable distance or willing to relocate? Please note: we do not provide relocation assistance.', 'Yes', YN],
    ['Will you require relocation support?', '', YN], ['Would you need to relocate in order to perform this role?', '', YN], ['Do you require relocation for this role?', '', YN], ['If offered this position, would you be able to fill it without relocation assistance?', '', YN], ['If you are open to relocate, where specifically?', '']],
  '"this position", "your current employer" and "your most recent role" are not your job title or company': [
    ['How did you hear about this position?', 'LinkedIn'], ['How did you hear about us? (For example: event, LinkedIn, referral, school, etc.)', 'LinkedIn'], ['What are your salary expectations for this position?', '24 LPA'], ["What's your earliest availability to start a new position?", '30 days'], ["How many weeks' notice would you need, including any notice period with your current employer?", '30 days'],
    ['This position requires occasional travel. Are you able to reliably travel within the metro area as needed?', ''], ['What is the yearly new logo quota you have carried in your most recent role?', ''], ['Title Held at Most Recent Employer', 'Software Engineer'], ['Current position', 'Software Engineer'], ['Current employer', 'Quillfeather Labs'], ['Title', 'Software Engineer'], ['Title of your thesis', '']],
  'a question that hangs on another answer, or is about somebody else, is left to the person': [
    ['If yes, could you please provide their full name and the nature of your relationship with them?', ''], ["If you were referred by an employee, please state their name", ''], ['If you selected "Other" as your school, please list the name here.', ''], ['If you chose other for how you heard about this opportunity, please specify', ''], ['Capco employee email address', ''], ['Alternate Email', ''], ['If applicable, please share your LinkedIn profile', 'https://www.linkedin.com/in/asha-example']],
  'places: all of what one box asks for, or nothing': [
    ['What city and state do you live in?', 'Bengaluru, Karnataka'], ['What is your current location (City, State/Province, Country)?', 'Bengaluru, Karnataka, India'], ['Current Address? (Street, City, State, Zip Code)', ''], ['Home Address State', 'Karnataka'], ['Country of birth', ''], ['What is your country of origin?', ''], ['Are you based in Germany?', ''],
    ['If you have a National Visa, please state the type', ''], ['Please confirm you hold a US state drivers licence', ''], ['What is your home mailing address?', '12 MG Road'], ['In which country/region are you currently based?', 'India', ['India', 'Palestine State']]],
  'pay, years and grades only in the terms they were saved in': [
    ['What is your annual salary expectation?', '24 LPA'], ['What is your expected CTC (in INR)?', '24 LPA'], ['What are your gross compensation expectations in EUR per month?', ''], ['What are your salary expectations (annual gross in Euro)?', ''], ['What are your hourly compensation expectations?', ''], ['Currency of the salary expectations', ''], ['The compensation for this role is about 35K per year. Does this align with your salary expectations?', ''],
    ['How many years of relevant experience do you have?', '3'], ['How many years of overall professional experience do you have?', '3'], ['How many years of experience do you have as an IT Project Coordinator?', ''], ['How many years of B2B sales experience do you have?', ''], ['How many years of experience do you have within Mechanical Engineering?', ''],
    ['Cumulative GPA', '8.6/10'], ['Please provide your cumulative GPA on a 4.0 scale.', ''], ['CGPA (out of 10)', '8.6/10'], ['Please provide your high school graduation date.', '']],
  'a word in passing is not the question': [
    ['Walk us through your process for turning raw keywords into a blog brief for a writer.', ''], ['Which mobile platforms have you worked with?', ''], ['What percentage of travel are you comfortable with?', ''], ['Please mention any gaps in your work history', ''], ['Which business unit are you applying to?', ''], ['What is your legal first and last name as it appears on official documents?', 'Asha Verma'],
    ["What's your current location, and are you open to travel for on-site client visits?", '']],
};
const TRAP_LIST = Object.values(TRAPS).flat();
// Work permission and sponsorship, answered for the country a question asks about (2026-12-31). For each person below:
// what must be written ('' = left to the person), in the order [India job, US job, a job whose country is not known]
const SPONSOR_OPTS = ['Yes, without restriction', 'No', 'I would require visa sponsorship'];
const PLACE_Q = [
  // [question, person A (may work in India and Germany, needs sponsorship in the US and Canada), person B (India only, sponsorship in every other country), choices]
  ['Are you legally authorized to work in the United States?', 'No', 'No'], ['Will you now or in the future require sponsorship to work in the U.S.?', 'Yes', 'Yes'],
  ['Are you legally authorized to work in Germany?', 'Yes', 'No'], ['Do you need visa sponsorship to work in Germany?', 'No', 'Yes'],
  ['Are you authorised to work in the UK?', '', 'No'], ['Do you have the right to work in the EU?', '', 'No'],
  ['Are you legally authorized to work in the country where this role is based?', ['Yes', 'No', ''], ['Yes', 'No', '']],
  ['Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa)?', ['No', 'Yes', ''], ['No', 'Yes', '']],
  ['Are you legally authorized to work in the United States without sponsorship?', 'No', 'No'], ['Are you eligible to work in Germany without requiring visa sponsorship?', 'Yes', 'No'],
  ['Are you authorized to work in the country for which you are applying, without requiring sponsorship?', ['Yes', 'No', ''], ['Yes', 'No', '']],
  ['Do you require sponsorship to continue working in your country of residence?', 'No', 'No'], ['Are you legally authorized to work in the country which you reside?', 'Yes', 'Yes'],
  ['(Skip this question if you are applying to work in Canada.) Do you now or in the future require sponsorship?', '', ''], ['Are you legally authorised to work in the country you selected?', '', ''],
  ['Are you authorized to work in the United States or Germany?', '', 'No'], ['Are you authorized to work in Georgia?', '', ''], ['Are you authorized to work in Texas?', '', ''],
  ['Will you require sponsorship to work in the country specified for this position? For example, in the U.S. if you are an F-1 student.', ['No', 'Yes', ''], ['No', 'Yes', '']],
  ['Do you require a visa to work in Germany?', '', 'Yes'], ['If you are authorized to work in the US, will you now or in the future require sponsorship?', '', ''],
  ['Right to Work: you must have the right to work in Canada. Do you need visa sponsorship?', ['', '', 'Yes'], ['', '', 'Yes']],
  ['May we ask: are you eligible to work in the United States?', 'I would require visa sponsorship', 'I would require visa sponsorship', SPONSOR_OPTS], ['Do you have the right to work in India?', 'Yes, without restriction', 'Yes, without restriction', SPONSOR_OPTS],
  ['Do you need sponsorship for this job?', ['', 'Yes, I need new sponsorship', ''], ['', 'Yes, I need new sponsorship', ''], ['No, I may work in the U.S. indefinitely', 'Yes, I need new sponsorship']],
];
const askPage = list => `<h1>Apply</h1><form>${list.map(([label, o], i) => `<div><label for="t${i}">${label.replace(/"/g, '&quot;')}</label><select id="t${i}"><option value="">Select...</option>${(o || YN).map((x, k) => `<option value="${k + 100}">${x}</option>`).join('')}</select></div>`).join('')}<button type="submit">Submit application</button></form>`;
FIX.where = page('Apply', askPage(PLACE_Q.map(q => [q[0], q[3]])));
FIX.traps = page('Apply', `<h1>Apply</h1><form>${TRAP_LIST.map(([label, , o], i) => `<div><label for="t${i}">${label.replace(/"/g, '&quot;')}</label>${o ? `<select id="t${i}"><option value="">Select...</option>${o.map((x, k) => `<option value="${k + 100}">${x}</option>`).join('')}</select>` : `<input id="t${i}">`}</div>`).join('')}<button type="submit">Submit application</button></form>`);
// forms in the other languages: the page itself says it is English, as many careers systems do
const ask = (q, i, yes, no) => q.type === 'yesno' ? `<fieldset><legend>${q.label}</legend><label><input type="radio" name="q${i}" value="1">${yes}</label><label><input type="radio" name="q${i}" value="2">${no}</label></fieldset>`
  : q.type === 'tick' ? `<label><input type="checkbox" name="q${i}"> ${q.label}</label>` : `<label for="q${i}">${q.label}</label><input id="q${i}" name="q${i}">`;
for (const code of Object.keys(FORMS)) FIX[`lang-${code}`] = page('Apply', `<h1>Apply</h1><form>${questions(code).map((q, i) => ask(q, i, FORMS[code][0], FORMS[code][1])).join('')}</form>`);
const boxes = (...labels) => page('Apply', `<h1>Apply</h1><form>${labels.map((l, i) => ask({ label: l }, i)).join('')}</form>`);
const NAMES = { 'names-fr': ['Prénom', 'Nom', 'Adresse e-mail'], 'names-fr2': ['Nom', 'Prénom', 'Nom de famille légal', 'Adresse e-mail'], 'names-de': ['Name', 'Telefonnummer', 'Wohnort'], 'names-de2': ['Vorname', 'Name', 'Telefonnummer'], 'names-es': ['Nombre', 'Correo electrónico'], 'names-pt': ['Nome próprio', 'Apelido', 'Telefone'], 'names-nl': ['Voornaam', 'Naam', 'Telefoonnummer'] };
for (const [k, l] of Object.entries(NAMES)) FIX[k] = boxes(...l);
FIX['lang-choices'] = page('Apply', `<h1>Apply</h1><form>
<label for="v">Vorname</label><input id="v">
<label for="y">Wie viele Jahre Berufserfahrung haben Sie?</label><select id="y"><option value="0">Bitte wählen</option><option>weniger als 1 Jahr</option><option>1-2 Jahre</option><option>3-5 Jahre</option><option>mehr als 5 Jahre</option></select>
<label for="l">Land</label><select id="l"><option value="0">Bitte auswählen</option><option>Deutschland</option><option>Indien</option><option>Österreich</option></select>
<label for="d">Höchster Bildungsabschluss</label><select id="d"><option value="0">Bitte wählen</option><option>Ausbildung</option><option>Bachelor</option><option>Master</option><option>Promotion</option></select>
<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title">Besitzen Sie eine Arbeitserlaubnis für Deutschland?</label><div><button type="button" onclick="window.__yn = 'Ja'">Ja</button><button type="button" onclick="window.__yn = 'Nein'">Nein</button></div></div>
<fieldset><legend>Bisherige Berufserfahrung als Schichtleiter</legend><label><input type="radio" name="s" value="1">1-2 Jahre</label><label><input type="radio" name="s" value="2">3-5 Jahre</label></fieldset></form>`);
FIX['lang-human'] = page('Einen Moment', '<h1>Bitte bestätigen Sie, dass Sie ein Mensch sind</h1><p>Das dauert nur einen Augenblick.</p>');
// Work permission asked in another language: for the country it names, else the job's own (here Germany); one that cannot
// be told is left ('' below). [question, person A, person B] as in PLACE_Q: y and n are that form's own yes and no
const PLACE_ABROAD = {
  de: [['Besitzen Sie eine gültige Arbeitserlaubnis?', 'y', 'n'], ['Besitzen Sie eine Arbeitserlaubnis für die Schweiz?', '', 'n'], ['Benötigen Sie Visumsponsoring, um in den USA zu arbeiten?', 'y', 'y'], ['Besitzen Sie eine Arbeitserlaubnis für das oben ausgewählte Land?', '', ''], ['Sind Sie berechtigt, in Bayern zu arbeiten?', '', ''], ['Sind Sie berechtigt, in Indien zu arbeiten?', 'y', 'y'], ['Besitzen Sie eine Arbeitserlaubnis für Ihr Wohnsitzland?', '', ''], ['Besitzen Sie eine Arbeitserlaubnis außerhalb der EU?', '', ''], ['Benötigen Sie Sponsoring (z. B. für die USA)?', '', ''], ['Falls ja, besitzen Sie eine Arbeitserlaubnis?', '', ''], ['Besitzen Sie eine Arbeitserlaubnis für diese Position in Vollzeit?', 'y', 'n']],
  fr: [['Êtes-vous autorisé à travailler aux États-Unis ?', 'n', 'n'], ['Avez-vous besoin d’un parrainage pour travailler en Allemagne ?', 'n', 'y'], ['Êtes-vous autorisé à travailler au Québec ?', '', ''], ['Êtes-vous autorisé à travailler dans votre pays de résidence ?', '', ''], ['Êtes-vous autorisé à travailler dans l’UE ?', '', 'n']],
  es: [['¿Tienes permiso de trabajo en Alemania?', 'y', 'n'], ['¿Tienes permiso de trabajo en CDMX?', '', ''], ['¿Tienes permiso de trabajo en un país fuera de la UE?', '', ''], ['¿Necesitas patrocinio de visa para trabajar en los Estados Unidos?', 'y', 'y'], ['¿Cuentas con permiso de residencia y permiso de trabajo en España?', '', 'n']],
  pt: [['Você está autorizado a trabalhar na Índia?', 'y', 'y'], ['Você está legalmente autorizado a trabalhar no país selecionado?', '', ''], ['Você está autorizado a trabalhar no Brasil?', '', 'n']],
  it: [['Sei autorizzato a lavorare negli Stati Uniti?', 'n', 'n'], ['Sei autorizzato a lavorare in Germania?', 'y', 'n'], ['Sei autorizzato a lavorare in Lombardia?', '', '']],
  nl: [['Heb je een geldige werkvergunning voor Duitsland?', 'y', 'n'], ['Heb je een geldige werkvergunning voor Nederland?', '', 'n'], ['Heb je een geldige werkvergunning voor Vlaanderen?', '', '']],
  pl: [['Czy posiadasz pozwolenie na pracę w Niemczech?', 'y', 'n'], ['Czy posiadasz pozwolenie na pracę w Czechach?', '', 'n'], ['Czy posiadasz pozwolenie na pracę w Krakowie?', '', '']],
  sv: [['Har du arbetstillstånd i Indien?', 'y', 'y'], ['Har du arbetstillstånd i Skåne?', '', ''], ['Har du arbetstillstånd i landet där du är bosatt?', '', '']],
  da: [['Har du arbejdstilladelse i Tyskland?', 'y', 'n'], ['Har du arbejdstilladelse uden for EU?', '', '']],
  no: [['Har du arbeidstillatelse i Canada?', 'n', 'n'], ['Har du arbeidstillatelse i Norge?', '', 'n']],
  fi: [['Onko sinulla työlupa Saksassa?', 'y', 'n'], ['Onko sinulla työlupa Tampereella?', '', ''], ['Onko sinulla työlupa?', 'y', 'n']],
};
for (const [code, list] of Object.entries(PLACE_ABROAD)) FIX[`where-${code}`] = page('Apply', `<h1>Apply</h1><form>${list.map(([label], i) => ask({ type: 'yesno', label }, i, FORMS[code][0], FORMS[code][1])).join('')}${questions(code).slice(0, 4).map((q, i) => ask(q, 90 + i)).join('')}</form>`); // four ordinary boxes say which language the form is in
FIX['where-more'] = page('Apply', `<h1>Apply</h1><form><label for="v">Vorname</label><input id="v"><label for="a">Besitzen Sie eine Arbeitserlaubnis für Deutschland?</label><select id="a"><option value="">Bitte wählen</option><option>Ja, als EU-Bürger</option><option>Ja, mit einem Visum</option><option>Nein</option></select>
<label for="b">Besitzen Sie eine gültige Arbeitserlaubnis?</label><select id="b"><option value="">Bitte wählen</option><option>Ja</option><option>Ja, mit einem Visum</option><option>Nein</option></select></form>`);
// English questions that were answered wrongly on real forms, and what must stand in them now
const EN = [['yesno', 'Are you legally authorized to work in Sweden without requiring employer sponsorship now or in the future?', ''], ['yesno', 'Do you need a work authorization to work in France?', ''], ['yesno', 'Will you require relocation support?', ''], ['yesno', 'If offered this position, would you be able to fill it without relocation assistance?', ''], ['yesno', 'Are you currently living and eligible to work in the Netherlands?', ''],
  ['text', 'Country of birth', ''], ['text', 'How did you hear about this position?', ME.howHeard], ['text', 'What are your salary expectations for this position?', ME.expectedSalary], ['text', 'Current position', ME.currentTitle], ['yesno', 'Are you legally authorized to work in the country where this role is based?', 'Yes'], ['yesno', 'Will you now or in the future require visa sponsorship?', 'No'], ['yesno', 'Are you willing to relocate for this position?', 'Yes']];
FIX['en-traps'] = page('Apply', `<h1>Apply</h1><form>${EN.map(([type, label], i) => ask({ type, label }, i, 'Yes', 'No')).join('')}</form>`);
FIX.website = page('Apply', '<h1>Apply</h1><form><label for="a">First name</label><input id="a"><label for="web">Website</label><input id="web"><label for="gh">GitHub</label><input id="gh"><button type="submit">Submit application</button></form>');
FIX.phones = page('Apply', '<h1>Apply</h1><form><label for="a">First name</label><input id="a"><label for="cc">Phone country code</label><input id="cc"><label for="ph">Phone number</label><input id="ph"><button type="submit">Submit application</button></form>');
FIX['auto-post'] = page('Software Engineer at Acme', '<h1>Software Engineer</h1><p>You will build services in Python and SQL.</p><p><a href="/f/auto-gh">Apply for this job</a></p><p><a href="/f/other">Other jobs at Acme</a></p>');
// a stand-in for the Lookout on this computer: what the extension asks and reports is kept here
const LK = { apps: [], prepared: null, calls: [], reports: [] };
const PDF = Buffer.from('%PDF-1.4\n% a made-up CV for a test\n%%EOF\n');
const AUTO_HARNESS = `<!doctype html><html><head><meta charset="utf-8"><title>Auto harness</title></head><body style="margin:0"><iframe id="site" style="width:1100px;height:880px;border:0"></iframe>
<script type="module">
import { makeAutoApply } from '/ext/autoapply.js';
const frame = document.getElementById('site'); const site = () => frame.contentWindow;
const copy = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
window.__store = { details: ${JSON.stringify(ME)} }; window.__runs = {}; window.__loads = 0;
const lookout = async (p, o = {}) => { const r = await fetch('/lk' + p, { method: o.method || 'GET', headers: o.body ? { 'content-type': 'application/json' } : {}, body: o.body ? JSON.stringify(o.body) : undefined }); const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || String(r.status)), { status: r.status }); return d; };
const lookoutBytes = async p => { const r = await fetch('/lk' + p); if (!r.ok) return null; const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (const c of b) s += String.fromCharCode(c); return btoa(s); };
// chrome.scripting.executeScript, for the one frame of this stand-in tab: the function runs in the site's own window
const exec = async (tabId, func, args) => { const w = site(); const fn = new w.Function('return (' + func.toString() + ')')(); const r = await fn.apply(null, args || []); return [{ frameId: 0, result: copy(r) }]; };
window.__core = makeAutoApply({ lookout, lookoutBytes, exec, tabUrl: async () => site().location.href,
  runs: { get: async () => copy(window.__runs), set: async r => { window.__runs = copy(r); } },
  local: { get: async d => { const o = {}; for (const k in d) o[k] = k in window.__store ? copy(window.__store[k]) : d[k]; return o; }, set: async o => { for (const k in o) window.__store[k] = copy(o[k]); } },
  limits: { outcomeMs: 8000, listMs: 0 } });
// a tab that finished loading: what chrome.tabs.onUpdated (status complete) does in background.js
frame.addEventListener('load', () => { window.__loads++; window.__core.onPage(1); });
frame.src = new URLSearchParams(location.search).get('fx');
</script></body></html>`;

// ------------------------------------------------------------------ a tiny server for the pages and the extension's files
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json' };
// a stand-in for the browser's extension API, for the panel and options page in a normal page: storage lives in
// the harness page, "executeScript" runs the function in the site frame next to the panel
const STUB = `
(function () {
  var host = window.parent !== window ? window.parent : window;
  var given = new URLSearchParams(location.search).get('store');
  host.__store = host.__store || (given ? JSON.parse(given) : {}); host.__opened = host.__opened || [];
  var site = function () { var f = host.document.querySelector('#site'); return f ? f.contentWindow : null; };
  var copy = function (x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); };
  window.confirm = function () { return true; };
  window.chrome = {
    storage: { local: {
      get: async function (d) { var out = {}; if (d && typeof d === 'object' && !Array.isArray(d)) { for (var k in d) out[k] = k in host.__store ? copy(host.__store[k]) : d[k]; } else { for (var k2 in host.__store) out[k2] = copy(host.__store[k2]); } return out; },
      set: async function (o) { for (var k in o) host.__store[k] = copy(o[k]); },
      remove: async function (ks) { [].concat(ks).forEach(function (k) { delete host.__store[k]; }); } } },
    tabs: {
      query: async function () { return [{ id: 1, url: site().location.href }]; },
      get: async function () { return { id: 1, url: site().location.href }; },
      create: async function (o) { host.__opened.push(o.url); return {}; } },
    scripting: { executeScript: async function (o) { var w = site(); var fn = new w.Function('return (' + o.func.toString() + ')')(); var r = await fn.apply(null, o.args || []); return [{ frameId: 0, result: copy(r) }]; } },
    runtime: { openOptionsPage: function () { host.__opened.push('options'); }, getURL: function (p) { return '/ext/' + p; } },
  };
})();`;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  if (u.pathname === '/stub.js') return send(200, MIME['.js'], STUB);
  if (u.pathname === '/harness') {
    const fx = u.searchParams.get('fx') || 'plain';
    return send(200, MIME['.html'], `<!doctype html><html><head><meta charset="utf-8"><title>Panel harness</title></head><body style="margin:0;display:flex;background:#d9d9d6;font:13px system-ui">
<iframe id="panel" style="width:380px;height:900px;border:0;border-right:1px solid #bbb;background:#fff;flex:none"></iframe><iframe id="site" src="${fx.startsWith('/') ? fx : '/f/' + fx}" style="flex:1;height:900px;border:0;background:#fff"></iframe>
<script>window.__store = ${u.searchParams.get('store') || '{}'}; window.__opened = []; var once = false; document.getElementById('site').addEventListener('load', function () { if (once) return; once = true; document.getElementById('panel').src = '/ext/popup.html'; });</script></body></html>`);
  }
  if (u.pathname === '/api/ext/hello') return send(200, MIME['.json'], JSON.stringify({ app: 'lookout', paired: true, profile: { label: 'Me', name: 'Asha Verma', skills: ['Python'], yearsExp: 3, email: ME.email, phone: '', github: ME.github, linkedin: '', portfolio: '', degree: '', gradYear: null } })); // the options page, paired
  if (u.pathname === '/autoharness') return send(200, MIME['.html'], AUTO_HARNESS);
  if (u.pathname.startsWith('/lk/')) { // the stand-in Lookout
    const p = u.pathname.slice(3); LK.calls.push(p + u.search);
    if (p === '/api/ext/sending') return send(200, MIME['.json'], JSON.stringify({ apps: LK.apps }));
    if (p === '/api/ext/prepared') return send(200, MIME['.json'], JSON.stringify({ prepared: LK.prepared }));
    if (p === '/api/ext/hello') return send(200, MIME['.json'], JSON.stringify({ app: 'lookout', paired: true, profile: { label: 'Me', name: 'Asha Verma', skills: [], email: ME.email } }));
    if (p === '/api/ext/file') return send(200, 'application/pdf', PDF);
    if (p === '/api/ext/apply-state') { let s = ''; req.on('data', c => { s += c; }); req.on('end', () => { let b = {}; try { b = JSON.parse(s); } catch { } LK.reports.push(b); send(200, MIME['.json'], JSON.stringify({ ok: true })); }); return; }
    return send(404, MIME['.json'], '{"error":"no such route"}');
  }
  if (u.pathname.startsWith('/f/')) {
    const name = u.pathname.startsWith('/f/multi/') ? (u.pathname.endsWith('step-2') ? 'step2' : 'step1') : u.pathname.slice(3);
    return FIX[name] ? send(200, MIME['.html'], FIX[name]) : send(404, 'text/plain', 'no such page');
  }
  if (u.pathname.startsWith('/ext/')) {
    const file = path.join(EXT, decodeURIComponent(u.pathname.slice(5)));
    if (!file.startsWith(EXT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, 'text/plain', 'missing');
    let body = fs.readFileSync(file);
    if (/\.(html)$/.test(file)) body = body.toString('utf8').replace('<script type="module"', '<script src="/stub.js"></script><script type="module"');
    return send(200, MIME[path.extname(file)] || 'application/octet-stream', body);
  }
  send(404, 'text/plain', 'not found');
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

// ------------------------------------------------------------------ the parts that need no browser
{
  const ids = KINDS.map(k => k.key); check('vocabulary: every kind has a unique key and patterns that compile', new Set(ids).size === ids.length && KINDS.every(k => Object.values(k.words || {}).flat().every(p => { try { new RegExp(p, 'u'); return true; } catch { return false; } })), `${KINDS.length} kinds, ${STORABLE.length} can be saved`);
  check('vocabulary: nothing sensitive can be saved', !STORABLE.some(k => /password|otp|card|bank|govId|dob|gender|ethnicity|veteran|disability|citizenship|orientation|religion|marital|secretQuestion|salutation|optin/.test(k)));
  const cd = cleanDetails({ ...ME, ...POISON, notes: 'x', phone: '4111 1111 1111 1111' });
  check('My details: passwords, codes, card numbers, IDs, date of birth and gender are refused', !('password' in cd.values) && !('govId' in cd.values) && !('otp' in cd.values) && !('card' in cd.values) && !('dob' in cd.values) && !('gender' in cd.values) && cd.refused.length >= 7, cd.refused.map(r => r.key).join(', '));
  check('My details: a card number typed into the phone box is refused too', !cd.values.phone && cd.refused.some(r => r.key === 'phone'));
  { const old = cleanDetails({ workAuth: 'Yes', sponsorship: 'No', workCountries: 'India' }), long = 'Germany, '.repeat(100);
    check('My details: the countries are what is kept for work permission; the plain Yes and No of older versions are not', old.values.workCountries === 'India' && !('workAuth' in old.values) && !('sponsorship' in old.values) && STORABLE.includes('sponsorCountries') && !STORABLE.some(k => /^(workAuth|sponsorship|workFree)$/.test(k)) && cleanDetails({ workCountries: long }).values.workCountries.length === long.trim().length);
    const f1 = withProfile({ country: 'Nepal' }, { country: 'India', workCountries: ['India', 'Germany'], sponsorCountries: ['Every other country'] }), f2 = withProfile(f1.values, { country: 'India', workCountries: ['India'], sponsorCountries: [] }, f1.taken);
    check('My details follows Lookout for the country lived in and the two country lists, and drops a list emptied there', f1.values.country === 'India' && f1.values.workCountries === 'India, Germany' && f1.values.sponsorCountries === 'Every other country' && f2.values.workCountries === 'India' && !('sponsorCountries' in f2.values), JSON.stringify([f1.values, f2.values])); }
  check('My details: secrets are recognised (card, IBAN, SSN, Aadhaar, PAN) and plain answers are not', looksSecret('4111-1111-1111-1111') && looksSecret('DE44 5001 0517 5407 3249 31') && looksSecret('123-45-6789') && looksSecret('1234 5678 9012') && looksSecret('ABCDE1234F') && !looksSecret('98765 43210') && !looksSecret('30 days') && !looksSecret('560001'));
  const fp = fromProfile({ name: 'Asha Verma', skills: ['Python', 'SQL'], yearsExp: 3 });
  check('My details: the Lookout profile prefills name, skills and years', fp.firstName === 'Asha' && fp.lastName === 'Verma' && fp.skills === 'Python, SQL' && fp.yearsExp === '3', JSON.stringify(fp));
  // one place for links and contact details: the Lookout profile (2026-12-23: a site set in Lookout never reached the forms)
  { const typed = { firstName: 'Ash', email: 'old@example.com', portfolio: 'https://old.example', noticePeriod: '30 days', phone: '+91 90000 00000' };
    const w = withProfile(typed, { name: 'Asha Verma', email: ME.email, phone: '', github: ME.github, linkedin: '', portfolio: ME.portfolio, degree: '', gradYear: null, otherLinks: [] });
    check('My details follows Lookout: a changed email or site there is what forms get; a name and an answer typed here stay, and so does a phone Lookout does not have', w.values.email === ME.email && w.values.portfolio === ME.portfolio && w.values.github === ME.github && w.values.firstName === 'Ash' && w.values.lastName === 'Verma' && w.values.noticePeriod === '30 days' && w.values.phone === '+91 90000 00000' && w.changed, JSON.stringify(w));
    const kept = {}; const local = { get: async d => { const o = {}; for (const k in d) o[k] = k in kept ? kept[k] : d[k]; return o; }, set: async o => { Object.assign(kept, o); } };
    const P1 = { name: 'Asha Verma', email: ME.email, phone: '', github: ME.github, linkedin: '', portfolio: ME.portfolio, degree: '', gradYear: null };
    await followProfile(local, P1); const again = await followProfile(local, P1); const gone = await followProfile(local, { ...P1, portfolio: '' }); const offline = await followProfile(local, { name: 'Asha Verma', skills: ['Python'] });
    check('...a site removed in Lookout is gone here too, nothing is written when nothing changed, and the copy without contact details removes none', !again.changed && !gone.values.portfolio && gone.values.github === ME.github && offline.values.github === ME.github && offline.values.email === ME.email && kept.detailsFrom.github === ME.github, JSON.stringify({ gone: gone.values, offline: offline.values })); }
  check('record: the address keeps a job id and drops tokens, sessions and fragments', cleanUrl('https://boards.example/acme/jobs/1?gh_jid=123&token=SECRET&session=abc#x') === 'https://boards.example/acme/jobs/1?gh_jid=123' && cleanUrl('https://x.example/apply?access_token=zzz') === 'https://x.example/apply');
  check('record: pages of one application share a job key', jobKey('https://acme.example/jobs/42/apply/step-1') === jobKey('https://acme.example/jobs/42/apply/step-2') && jobKey('https://acme.wd1.myworkdayjobs.com/en-US/External/job/Bengaluru/Analyst_R123/apply/applyManually') === 'acme.wd1.myworkdayjobs.com/en-us/external/job/bengaluru/analyst_r123' && jobKey('https://acme.example/jobs/42') !== jobKey('https://acme.example/jobs/43'));
  const fr = fieldRecord({ label: 'Password', kind: 'password', type: 'password', value: 'x', recorded: true });
  check('record: a password field keeps its label and "not recorded"', fr.value === null && fr.recorded === false && fr.label === 'Password');
  const t0 = Date.parse('2026-12-10T10:00:00Z');
  let apps = upsertApplication([], { url: 'https://acme.example/jobs/42/apply/step-1?token=abc', title: 'Apply', fields: [{ label: 'Email', kind: 'email', value: 'a@example.com', filledByLookout: true, recorded: true }] }, { now: t0 }).apps;
  apps = upsertApplication(apps, { url: 'https://acme.example/jobs/42/apply/step-2', fields: [{ label: 'City', kind: 'city', value: 'Bengaluru', recorded: true }] }, { now: t0 + 5 * 60e3, lookoutId: 'job-1' }).apps;
  apps = upsertApplication(apps, { url: 'https://acme.example/jobs/42/apply/step-2', fields: [{ label: 'City', kind: 'city', value: 'Mysuru', recorded: true }] }, { now: t0 + 6 * 60e3 }).apps;
  apps = upsertApplication(apps, { url: 'https://acme.example/jobs/77/apply', fields: [] }, { now: t0 + 90 * 60e3 }).apps;
  check('record: two pages of one application join; filling a page again updates it; another job later is a new record', apps.length === 2 && apps[1].pages.length === 2 && apps[1].pages[1].fields[0].value === 'Mysuru' && apps[1].lookoutId === 'job-1' && apps[1].pages[0].url === 'https://acme.example/jobs/42/apply/step-1', apps.map(a => `${a.key}:${a.pages.length}`).join(' | '));
  const txt = appText(apps[1]); const js = JSON.parse(appJson(apps[1]));
  check('record: Copy gives plain text with every page and answer; Download gives JSON with the kind names', /Page 2: https:\/\/acme\.example\/jobs\/42\/apply\/step-2/.test(txt) && /Email: a@example\.com {2}\[filled by Lookout\]/.test(txt) && js.format === 'lookout-application-record' && js.kindNames.city === 'City' && js.pages.length === 2, txt.split('\n').slice(0, 3).join(' / '));
  const offers = rememberOffers([{ kind: 'noticePeriod', value: '30 days', recorded: true }, { kind: 'email', value: 'x@example.com', recorded: true }, { kind: 'other', value: 'z', recorded: true }, { kind: 'currentTitle', value: 'Engineer', recorded: true, filledByLookout: true }, { kind: 'gender', value: 'Woman', recorded: false }], { email: 'a@example.com' }, {});
  check('remember: offered only for a clear kind you typed that My details lacks', offers.length === 1 && offers[0].kind === 'noticePeriod' && offers[0].label === 'Notice period', JSON.stringify(offers));
  check('remember: not offered again after No', rememberOffers([{ kind: 'noticePeriod', value: '30 days', recorded: true }], {}, { noticePeriod: true }).length === 0);
}

// ------------------------------------------------------------------ the reader and filler in real pages
const br = await openBrowser(ORIGIN, { width: 1440, height: 900 });
const SRC = formAgent.toString(); const VOC = JSON.stringify(FORM_VOCAB); const ROLE = { countries: ['India'] }; // the made-up jobs are in India
const open = async (p) => { await br.goto(ORIGIN + p); await br.waitFor(`document.readyState === 'complete'`, 10000); await br.js(`window.__lf = ${SRC}; window.__V = ${VOC}; return 1;`); };
const agent = (cmd, extra = {}) => br.js(`return await window.__lf(${JSON.stringify(cmd)}, Object.assign({ vocab: window.__V, role: ${JSON.stringify(ROLE)} }, ${JSON.stringify(extra)}));`);
const val = sel => br.js(`const e = document.querySelector(${JSON.stringify(sel)}); return e ? (e.tagName === 'SELECT' ? (e.options[e.selectedIndex] || {}).text || '' : e.value) : null;`);
const by = (r, label) => r.fields.find(f => f.label.toLowerCase().startsWith(label.toLowerCase()));
const rate = (name, r) => { const n = r.fields.length, f = r.fields.filter(x => x.status === 'filled').length, can = r.fields.filter(x => x.cls === 'fill').length; note(`fill rate: ${name}`, `${f} of ${n} fields filled (${Math.round(100 * f / Math.max(1, n))}%); ${f} of the ${can} Lookout fills from My details. Not filled: ${r.fields.filter(x => x.status !== 'filled').map(x => `${x.label.slice(0, 40)} [${x.kind}/${x.status}]`).join('; ')}`); return { n, f, can }; };
const typeTrusted = async (sel, text) => { await br.js(`document.querySelector(${JSON.stringify(sel)}).focus(); return 1;`); await br.send('Input.insertText', { text }); await sleep(100); };
const VALUES = { ...ME, ...POISON };
const fillRates = {};

try {
  // ---- a Website box: their own site, else their GitHub (a real application went out with it blank on 2026-12-23)
  { const webs = async values => { await open('/f/website'); await agent('fill', { values }); return [await val('#web'), await val('#gh')]; };
    const own = await webs(ME); const none = await webs({ ...ME, portfolio: '' }); const nothing = await webs({ firstName: 'Asha' });
    check('Website: filled with their own site; with none, their GitHub address; with neither, left empty', own.join() === [ME.portfolio, ME.github].join() && none.join() === [ME.github, ME.github].join() && nothing.join() === ',', JSON.stringify({ own, none, nothing })); }

  { await open('/f/phones'); await agent('fill', { values: { ...ME, phone: `${ME.phoneCountryCode} ${ME.phone}` } });
    const got = [await val('#cc'), await val('#ph')]; check('Phone: a number kept with its country code (as Lookout has it) goes in without it where the code has its own box', got.join('|') === `${ME.phoneCountryCode}|${ME.phone}`, got.join('|')); }

  // ---- a plain labelled form
  await open('/f/plain');
  const scan = await agent('scan');
  check('plain form: found as an application form, with no sign-in or check in the way', scan.isForm && !scan.gates.length, `${scan.fields.length} fields`);
  const kinds = Object.fromEntries(scan.fields.map(f => [f.label, f.kind]));
  check('plain form: questions understood', kinds['First name'] === 'firstName' && kinds['Last name'] === 'lastName' && kinds['Email address'] === 'email' && kinds['Mobile phone'] === 'phone' && kinds['Country'] === 'country' && kinds['LinkedIn profile'] === 'linkedin' && kinds['Years of experience'] === 'yearsExp' && kinds['Are you legally authorized to work in India?'] === 'workAuth' && /^Will you now/.test(scan.fields.find(f => f.kind === 'sponsorship')?.label || '') && kinds['Notice period'] === 'noticePeriod', JSON.stringify(kinds).slice(0, 600));
  check('plain form: sensitive and personal questions recognised as such', kinds['Date of birth'] === 'dob' && kinds['National ID number'] === 'govId' && kinds['Gender'] === 'gender' && scan.fields.find(f => /privacy policy/.test(f.label))?.cls === 'agreement' && scan.fields.find(f => /future opportunities/.test(f.label))?.kind === 'optin' && kinds['Résumé / CV'] === 'resume' && kinds['Why do you want to join Acme?'] === 'whyCompany' && kinds['Referrer’s first name'] !== 'firstName', JSON.stringify([kinds['Date of birth'], kinds['National ID number'], kinds['Gender'], kinds['Referrer’s first name']]));
  check('plain form: required flags read from required, aria-required and "*"', by(scan, 'First name').required && by(scan, 'Will you now').required && !by(scan, 'City').required);
  const r1 = await agent('fill', { values: VALUES });
  fillRates.plain = rate('plain labelled form', r1);
  check('plain form: text fields filled', await val('#fn') === 'Asha' && await val('#ln') === 'Verma' && await val('#em') === ME.email && await val('#city') === 'Bengaluru' && await val('#li') === ME.linkedin, [await val('#fn'), await val('#em')].join(' '));
  check('plain form: phone with its country code when the form has no separate code box', await val('#ph') === '+91 98765 43210', await val('#ph'));
  check('plain form: selects chosen by text (India, 3-5 for 3 years, Yes)', await val('#country') === 'India' && await val('#yrs') === '3-5' && await val('#auth') === 'Yes', [await val('#country'), await val('#yrs'), await val('#auth')].join(' | '));
  check('plain form: radio group answered by its labels (sponsorship: No)', await br.js(`return document.querySelector('input[name=spons][value=n]').checked && !document.querySelector('input[name=spons][value=y]').checked;`));
  check('plain form: the value you typed is never overwritten', await val('#cur') === 'Typed By Me' && by(r1, 'Current company').status === 'yours');
  check('plain form: nothing sensitive is filled (ID, date of birth, gender, referrer)', await val('#nid') === '' && await val('#dob') === '' && await val('#gender') === 'Choose' && await val('#refn') === '', [await val('#nid'), await val('#dob'), await val('#gender')].join('|'));
  check('plain form: agreement and opt-in boxes are never ticked', await br.js(`return !document.querySelector('#agree').checked && !document.querySelector('#news').checked;`));
  check('plain form: Submit and Next are never clicked, the form is never sent', JSON.stringify(await br.js('return window.__clicks;')) === JSON.stringify({ submit: 0, next: 0, agree: 0, other: 0 }), JSON.stringify(await br.js('return window.__clicks;')));
  check('plain form: what needs you is named (résumé to attach, the "why" question, notice period not saved)', by(r1, 'Résumé').status === 'file' && by(r1, 'Why do you want').status === 'needs' && by(r1, 'Notice period').status === 'missing');
  check('plain form: filled fields carry an outline on the field itself, and nothing is added to the page', await br.js(`return getComputedStyle(document.querySelector('#fn')).outlineStyle === 'solid' && getComputedStyle(document.querySelector('#nid')).outlineStyle !== 'solid' && document.querySelectorAll('body > *:not(h1):not(form):not(script)').length === 0;`));
  check('plain form: the values of the ID and date-of-birth fields never leave the page', by(r1, 'National ID').value === null && by(r1, 'Date of birth').value === null && by(r1, 'Gender').value === null && !/hunter2|X1234567|1990-01-01/.test(JSON.stringify(r1)));
  // you change a field Lookout filled: its outline goes, and a second fill leaves your change alone
  await br.js(`const e = document.querySelector('#city'); e.select(); return 1;`); await typeTrusted('#city', 'Mysuru');
  check('your edit: the outline comes off a field you change', await br.js(`return getComputedStyle(document.querySelector('#city')).outlineStyle !== 'solid';`));
  const r1b = await agent('fill', { values: { ...VALUES, email: 'new.address@example.com' } });
  check('your edit: filling again keeps your change, and updates what only Lookout had put there', (await val('#city')).endsWith('Mysuru') && await val('#em') === 'new.address@example.com' && by(r1b, 'City').status === 'yours', [await val('#city'), await val('#em')].join(' | '));
  check('the page: no errors', !br.errors.length, br.errors.slice(0, 3).join(' / '));

  // ---- autocomplete tokens only
  await open('/f/autocomplete');
  const r2 = await agent('fill', { values: VALUES }); fillRates.autocomplete = rate('autocomplete tokens only', r2);
  const v2 = await br.js(`return [...document.querySelectorAll('input')].map(i => i.value);`);
  check('autocomplete only: every field with a token is filled from the token', v2.slice(0, 10).join('|') === ['Asha', 'Verma', ME.email, '+91 98765 43210', '12 MG Road', 'Bengaluru', '560001', 'India', 'Quillfeather Labs', 'https://asha.example'].join('|'), v2.join('|'));
  check('autocomplete only: a card-number box and a birthday box stay empty', v2[10] === '' && v2[11] === '' && r2.fields[10].kind === 'card' && r2.fields[11].kind === 'dob');

  // ---- placeholders and no labels
  await open('/f/placeholders');
  const r3 = await agent('fill', { values: VALUES }); fillRates.placeholders = rate('placeholders, no labels', r3);
  const v3 = await br.js(`return [...document.querySelectorAll('input')].map(i => i.value);`);
  check('placeholders: filled from placeholder text', v3.slice(0, 7).join('|') === ['Asha', 'Verma', ME.email, '+91 98765 43210', ME.linkedin, 'Quillfeather Labs', '24 LPA'].join('|'), v3.join('|'));
  check('placeholders: a box asking for a password is never filled, even when it is a text box', v3[7] === '' && r3.fields[7].kind === 'password');

  // ---- a controlled (React-style) input
  await open('/f/react');
  const r4 = await agent('fill', { values: VALUES });
  await br.js('window.__render(); return 1;'); await sleep(50);
  const st = await br.js('return window.__state;');
  check('controlled inputs: the value reaches the framework’s state through the input event (not a plain .value write)', st.firstName === 'Asha' && st.email === ME.email && st.yoe === '3' && await val('#r1') === 'Asha' && (await br.js('return window.__directWrites;')) === 0, JSON.stringify(st));
  check('controlled inputs: all three counted as filled', r4.fields.filter(f => f.status === 'filled').length === 3);

  // ---- selects and radios
  await open('/f/choices');
  const r5 = await agent('fill', { values: VALUES }); fillRates.choices = rate('selects and radios', r5);
  check('choices: country by name in an option with its code ("INDIA (IN)")', await val('#c1') === 'INDIA (IN)');
  check('choices: dial code +91 picked; the national number goes in the phone box', await val('#c2') === '+91 India' && await val('#c3') === '98765 43210', [await val('#c2'), await val('#c3')].join(' | '));
  check('choices: yes/no answered in long option texts ("Yes, I am authorized"), sponsorship No', await val('#c4') === 'Yes, I am authorized' && await val('#c5') === 'No');
  check('choices: degree "Bachelor’s" matches "Bachelor\'s Degree"; 3 years matches "3-5 years"; year 2022', await val('#c6') === "Bachelor's Degree" && await val('#c7') === '3-5 years' && await val('#c8') === '2022', [await val('#c6'), await val('#c7'), await val('#c8')].join(' | '));
  check('choices: a radio group (relocate: Yes)', await br.js(`return document.querySelector('input[name=rel][value=yes]').checked;`));
  check('choices: a Mr/Ms title is left for you; a month box with only a year saved is left for you', await val('#c9') === '-' && by(r5, 'Title').cls === 'left' && await val('#c10') === '' && by(r5, 'Graduation date').status === 'needs', [by(r5, 'Title').kind, by(r5, 'Graduation date').status].join(' '));
  const us = await (async () => { await open('/f/choices'); return agent('fill', { values: { ...VALUES, phoneCountryCode: '+1', country: 'Canada' } }); })();
  check('choices: the same dial code for two countries (+1) is settled by your country', await val('#c2') === '+1 Canada', await val('#c2'));
  void us;

  // ---- ARIA combobox
  await open('/f/combo');
  const r6 = await agent('fill', { values: VALUES }); fillRates.combo = rate('ARIA combobox', r6);
  check('combobox: opened, the option matching "India" chosen (not "Indonesia")', await val('#cb') === 'India' && (await br.js('return window.__chosen.cb;')) === 'India' && by(r6, 'Country').status === 'filled', await val('#cb'));
  check('combobox: no option matches "LinkedIn": left alone, empty and closed', await val('#hh') === '' && (await br.js(`return document.querySelector('#hh-list').hidden;`)) && by(r6, 'How did you hear').status === 'nochoice', `${await val('#hh')} / ${by(r6, 'How did you hear').status}`);
  check('combobox: nothing submitted', (await br.js('return window.__clicks.submit;')) === 0);

  // ---- two pages of one application
  await open('/f/multi/apply/acme-123/step-1');
  const p1 = await agent('fill', { values: { ...VALUES } });
  let store = upsertApplication([], { ...p1, url: await br.js('return location.href;') }).apps;
  await br.js(`document.querySelector('a').click(); return 1;`); await sleep(600);
  check('two pages: Lookout never moves to the next page itself (the test did)', (await br.js('return location.pathname;')).endsWith('/step-2'));
  await br.js(`window.__lf = ${SRC}; window.__V = ${VOC}; return 1;`);
  const p2 = await agent('fill', { values: { ...VALUES } });
  check('two pages: page two filled (street, city, LinkedIn, Yes)', await val('#b1') === '12 MG Road' && await val('#b2') === 'Bengaluru' && await val('#b3') === ME.linkedin && await val('#b5') === 'Yes');
  store = upsertApplication(store, { ...p2, url: await br.js('return location.href;') }).apps;
  check('two pages: one record with both pages, in order', store.length === 1 && store[0].pages.length === 2 && store[0].pages[0].fields.some(f => f.kind === 'email' && f.filled) && store[0].pages[1].fields.some(f => f.kind === 'city' && f.value === 'Bengaluru'), store.map(a => `${a.key} ${a.pages.map(p => p.url).join(', ')}`).join(' | '));
  // you type the notice period Lookout did not have; opening the panel again offers to remember it
  await typeTrusted('#b4', '30 days');
  const again = await agent('scan');
  store = upsertApplication(store, { ...again, url: await br.js('return location.href;') }).apps;
  const off = rememberOffers(again.fields, ME, {});
  check('remember: what you typed is in the record, and Lookout offers to remember it', store[0].pages[1].fields.find(f => f.kind === 'noticePeriod')?.value === '30 days' && off.length === 1 && off[0].kind === 'noticePeriod' && off[0].value === '30 days', JSON.stringify(off));

  // ---- sign-in, code and check pages
  { await open('/f/traps'); await agent('fill', { values: { ...VALUES, noticePeriod: '30 days', grade: '8.6/10' } });
    const got = await br.js(`return [...document.querySelectorAll('[id^="t"]')].filter(e => /^t\\d+$/.test(e.id)).map(e => e.tagName === 'SELECT' ? (e.value ? e.options[e.selectedIndex].text : '') : e.value);`); let i = 0;
    for (const [name, list] of Object.entries(TRAPS)) { const bad = list.map(([label, want]) => { const g = got[i++]; return g === want ? '' : `${label} -> "${g}", not "${want}"`; }).filter(Boolean); check(`real questions: ${name}`, got.length === TRAP_LIST.length && !bad.length, bad.join(' / ')); } }
  // "Yes, without restriction" is only for somebody who needs no sponsorship
  { await open('/f/traps'); await agent('fill', { values: { ...VALUES, sponsorCountries: 'United States' } }); const n = TRAP_LIST.findIndex(x => x[1] === 'Yes, without restriction');
    check('real questions: "Yes, without restriction" is not picked for somebody who needs sponsorship', !(await br.js(`return document.getElementById('t${n}').value;`))); }
  // the country a question asks about decides: named in it, the one lived in, or the job's own; not known: left, and why
  { const read = () => br.js(`return [...document.querySelectorAll('select')].map(e => (e.value ? e.options[e.selectedIndex].text : ''));`);
    const people = { A: { workCountries: 'India, Germany', sponsorCountries: 'United States, Canada' }, B: { workCountries: 'India', sponsorCountries: 'Every other country' } }; const jobs = [['India'], ['United States'], []]; let last = null;
    for (const [n, who] of Object.keys(people).entries()) { const bad = [];
      for (const [j, countries] of jobs.entries()) { await open('/f/where'); const r = await agent('fill', { values: { country: 'India', ...people[who] }, role: { countries } }); if (who === 'A' && j === 0) last = r; const got = await read();
        PLACE_Q.forEach((q, i) => { const want = Array.isArray(q[n + 1]) ? q[n + 1][j] : q[n + 1]; if (got[i] !== want) bad.push(`${q[0]} (job: ${countries[0] || 'not known'}) -> "${got[i]}", not "${want}"`); }); }
      check(who === 'A' ? 'work permission and sponsorship are answered for the country a question asks about; a country on neither list, or one Lookout cannot tell, is left' : '..."Every other country" answers for all the countries that are not on the first list', !bad.length, bad.join(' / ')); }
    const uk = by(last, 'Are you authorised to work in the UK'), tx = by(last, 'Are you authorized to work in Texas');
    check('...and what is left says why: which country is on neither list, or that the country cannot be told', uk?.status === 'needs' && uk.say === 'answer this yourself: United Kingdom is on neither of your country lists' && /cannot tell which country/.test(tx?.say || ''), JSON.stringify([uk?.say, tx?.say]));
    await open('/f/where'); await agent('fill', { values: { country: 'United States', workCountries: 'United States', sponsorCountries: 'United States' }, role: { countries: ['United States'] } }); const both = await read();
    check('...a country on both lists: allowed to work there, sponsorship needed, and never "without"', both[0] === 'Yes' && both[1] === 'Yes' && both[6] === 'Yes' && both[7] === 'Yes' && both[8] === 'No', JSON.stringify(both.slice(0, 9)));
    await open('/f/where'); const none = await agent('fill', { values: { country: 'India', workAuth: 'Yes', sponsorship: 'No' } });
    check('...with nothing saved nothing is answered, not even from the Yes and No kept by an older version', (await read()).every(x => !x) && by(none, 'Are you legally authorized to work in Germany').status === 'missing');
    await open('/f/where'); await agent('fill', { values: { country: 'India', ...people.B }, role: { countries: ['India', 'United States'] } }); const two = await read();
    check('...a job in two countries with different answers is left, and one the person may not work in at all is answered', two[6] === '' && two[7] === '' && two[0] === 'No', JSON.stringify(two.slice(0, 9))); }
  // ---- the other languages: 11 forms, their ordinary questions and the traps real forms set
  // ... for somebody who may work everywhere, and for somebody who needs a sponsor outside India
  const ALL = COUNTRY_NAMES.join(', '); const AT = { de: 'Germany', fr: 'France', es: 'Spain', pt: 'Brazil', it: 'Italy', nl: 'Netherlands', pl: 'Poland', sv: 'Sweden', da: 'Denmark', no: 'Norway', fi: 'Finland' };
  for (const code of Object.keys(FORMS)) for (const may of [true, false]) {
    await open(`/f/lang-${code}`); const r = await agent('fill', { values: { ...VALUES, noticePeriod: '30 days', relocate: 'Yes', ...(may ? { workCountries: ALL, sponsorCountries: '' } : { workCountries: 'India', sponsorCountries: 'Every other country' }) }, role: { countries: [AT[code]] } }); const qs = questions(code); const [yes, no] = FORMS[code];
    // somebody who may work there is asked about a visa or a permit, not about a sponsor: theirs to answer, as in English
    const visa = q => may && q.want === 'sponsorship' && !/spons|patroc|parrain/i.test(q.label);
    const bad = qs.map((q, i) => { const f = r.fields[i]; if (!f) return `${q.label}: not read`; const w = visa(q) ? (f.status === 'needs' ? '' : `${q.label}: ${f.status} "${f.value}"`) : wrong(q, f); return w || (q.type === 'yesno' && f.status === 'filled' && f.value !== (q.want === 'relocate' || (q.want === 'sponsorship') !== may ? yes : no) ? `${q.label}: "${f.value}"` : ''); }).filter(Boolean);
    check(`a form in another language (${code}): ${qs.length} questions, each filled right or left to the person${may ? '' : ', for somebody who needs a sponsor there'}`, r.fields.length === qs.length && !bad.length, bad.slice(0, 6).join(' / '));
  }
  { const people = { A: { workCountries: 'India, Germany', sponsorCountries: 'United States, Canada' }, B: { workCountries: 'India', sponsorCountries: 'Every other country' } };
    for (const [code, list] of Object.entries(PLACE_ABROAD)) { const bad = []; const [yes, no] = FORMS[code];
      for (const [n, who] of Object.keys(people).entries()) { await open(`/f/where-${code}`); const r = await agent('fill', { values: { country: 'India', ...people[who] }, role: { countries: ['Germany'] } });
        list.forEach((q, i) => { const f = r.fields[i]; const got = f?.status === 'filled' ? f.value : ''; const want = { y: yes, n: no }[q[n + 1]] || ''; if (got !== want) bad.push(`${q[0]} (${who}) -> "${got}", not "${want}" (${f?.kind}/${f?.status} ${f?.say || ''})`); }); }
      check(`work permission asked in another language (${code}): the country it names, else the job's own; one that cannot be told is left`, !bad.length, bad.join(' / ')); }
    await open('/f/where-more'); await agent('fill', { values: { country: 'India', ...people.A }, role: { countries: ['Germany'] } }); const got = [await val('#a'), await val('#b')].join('|');
    check('a yes in another language that says more ("Ja, mit einem Visum") is never picked; the bare "Ja" is', got === 'Bitte wählen|Ja', got); }
  { const held = async k => { await open(`/f/${k}`); await agent('fill', { values: { ...VALUES } }); return Promise.all(NAMES[k].map((_, i) => val(`#q${i}`))); }; const both = `${ME.firstName} ${ME.lastName}`; const got = {}; for (const k of Object.keys(NAMES)) got[k] = (await held(k)).slice(0, 3).join('|');
    check('a box that says only "Name", "Nom" or "Apelido": the last name beside a first name, the first name beside a last name, both when it stands alone', got['names-fr'] === `${ME.firstName}|${ME.lastName}|${ME.email}` && got['names-fr2'] === `${ME.lastName}|${ME.firstName}|${ME.lastName}` && got['names-de'].startsWith(`${both}|`) && got['names-de2'].startsWith(`${ME.firstName}|${ME.lastName}|`) && got['names-es'] === `${both}|${ME.email}` && got['names-pt'].startsWith(`${ME.firstName}|${ME.lastName}|`) && got['names-nl'].startsWith(`${ME.firstName}|${ME.lastName}|`), JSON.stringify(got)); }
  { await open('/f/lang-choices'); await agent('fill', { values: { ...VALUES, yearsExp: '3', workCountries: 'Germany' } }); const got = [await val('#y'), await val('#l'), await val('#d'), await br.js('return window.__yn;')].join('|');
    check('choices in another language: the range the years fall in, the country by its own name there, the degree; "Bitte wählen" is no answer; the Ja button; years in one role are left', got === '3-5 Jahre|Indien|Bachelor|Ja' && await br.js(`return !document.querySelector('[name=s]:checked');`), got); }
  { await open('/f/lang-human'); const g = await agent('scan'); check('a "prove you are human" page in another language is a check for you', g.gates.some(x => x.kind === 'check'), JSON.stringify(g.gates)); }
  { await open('/f/en-traps'); const r = await agent('fill', { values: { ...VALUES, relocate: 'Yes' } }); const bad = EN.map(([, label, want], i) => (r.fields[i]?.status === 'filled' ? r.fields[i].value : '') === want ? '' : `${label}: "${r.fields[i]?.value}"`).filter(Boolean);
    check('English: "authorised without sponsorship", "do you need a permit", relocation support and "do you live there and" are left to the person; "this position" is not your job title', r.fields.length === EN.length && !bad.length, bad.join(' / ')); }
  check('what is secret in another language is known before anything is kept: ID numbers, bank details, passwords; a name is not', ['CPF', 'DNI / NIE', 'Codice fiscale', 'PESEL', 'Personnummer', 'Numéro de sécurité sociale', 'Passwort', 'Rekeningnummer'].every(secretElsewhere) && !['Vorname', 'Apellidos', 'Código postal', 'Puhelinnumero', 'First name'].some(secretElsewhere));
  check('the résumé box is known in another language; the cover letter box is not one', ['Lebenslauf hochladen', 'Currículum', 'Životopis / CV', 'Ansioluettelo', 'Resume/CV'].every(isCvBox) && !['Anschreiben', 'Lettre de motivation', 'Cover Letter'].some(isCvBox));
  await open('/f/login');
  const g1 = await agent('scan'); const g1f = await agent('fill', { values: VALUES });
  check('sign-in page: recognised; nothing filled, not even the email', g1.gates.some(g => g.kind === 'signin') && g1f.refused && await val('#u') === '' && !g1f.fields.some(f => f.status === 'filled'));
  check('sign-in page: the password in the page never leaves it', !JSON.stringify([g1, g1f]).includes('secret-pass-in-page') && by(g1, 'Password').value === null);
  await open('/f/code'); const g2 = await agent('scan');
  check('code page: a one-time code box is recognised as a step for you', g2.gates.some(g => g.kind === 'code'));
  await open('/f/challenge'); const g3 = await agent('scan');
  check('check page: "verify you are human" with a challenge frame is a check for you', g3.gates.some(g => g.kind === 'check'), JSON.stringify(g3.gates));
  await open('/f/recaptcha'); const g4 = await agent('scan');
  await open('/f/turnstile'); const g5 = await agent('scan');
  check('check widgets by address and attribute: a visible reCAPTCHA (google.com/recaptcha) and Turnstile (challenges.cloudflare.com) on a page with no real form', g4.gates.some(g => g.kind === 'check') && g5.gates.some(g => g.kind === 'check'));
  await open('/f/inform'); const g6 = await agent('fill', { values: VALUES });
  check('a check inside a real form: the fields are filled, the check is left alone and named', !g6.refused && g6.inFormCheck && !g6.gates.length && await val('#a') === 'Asha' && (await br.js(`return getComputedStyle(document.querySelector('.h-captcha iframe')).outlineStyle;`)) !== 'solid');
  await open('/f/badge'); const g7 = await agent('scan');
  check('an invisible reCAPTCHA badge (as Greenhouse pages carry) is not a check', !g7.gates.length && !g7.inFormCheck);
  await open('/f/embed'); const g8 = await agent('scan');
  check('a form inside another site’s frame: named as a part that cannot be reached', g8.frames.length === 1 && g8.frames[0].host === 'job-boards.greenhouse.example' && !g8.isForm, JSON.stringify(g8.frames));

  // ---- careers systems
  await open('/f/greenhouse');
  const gs = await agent('scan');
  check('Greenhouse: recognised', gs.system === 'Greenhouse' && gs.isForm);
  const gh = await agent('fill', { values: VALUES }); fillRates.greenhouse = rate('Greenhouse stand-in', gh);
  check('Greenhouse: names, email, preferred name filled', await val('#first_name') === 'Asha' && await val('#last_name') === 'Verma' && await val('#email') === ME.email && await val('#preferred_name') === 'Asha');
  check('Greenhouse: the phone fieldset’s "Country" is the dial code: India +91 chosen, national number in Phone', (await br.js('return window.__chosen.country;')) === 'India +91' && await val('#phone') === '98765 43210', `${await br.js('return window.__chosen.country;')} / ${await val('#phone')}`);
  check('Greenhouse: location typed, the matching suggestion chosen', (await br.js(`return window.__chosen['candidate-location'];`)) === 'Bengaluru, Karnataka, India', await br.js(`return window.__chosen['candidate-location'];`));
  check('Greenhouse: years select (3-5 years) and work authorisation (Yes) chosen in react-select menus', (await br.js('return window.__chosen.question_4;')) === '3-5 years' && (await br.js('return window.__chosen.question_8;')) === 'Yes');
  check('Greenhouse: gender left, privacy notice not ticked, a two-question box and "why" left for you, résumé pointed at', !(await br.js('return window.__chosen.question_7;')) && !(await br.js(`return document.getElementById('question_6[]_1').checked;`)) && await val('#question_3') === '' && await val('#question_2') === '' && by(gh, 'Resume/CV').status === 'file' && by(gh, 'Cover Letter').status === 'file', JSON.stringify([by(gh, 'What city').kind, by(gh, 'Gender').status]));
  check('Greenhouse: never submitted', (await br.js('return window.__clicks.submit;')) === 0);

  await open('/f/lever');
  const lv = await agent('fill', { values: VALUES }); fillRates.lever = rate('Lever stand-in', lv);
  check('Lever: recognised; full name, email, phone, location, company and links filled', lv.system === 'Lever' && await val('[name=name]') === 'Asha Verma' && await val('[name=email]') === ME.email && await val('[name=phone]') === '+91 98765 43210' && await val('[name=location]') === 'Bengaluru, India' && await val('[name=org]') === 'Quillfeather Labs' && await val('[name="urls[LinkedIn]"]') === ME.linkedin && await val('[name="urls[GitHub]"]') === ME.github && await val('[name="urls[Portfolio]"]') === ME.portfolio, [await val('[name=name]'), await val('[name=location]')].join(' | '));
  check('Lever: preferred name card filled; pronunciation and "why" left for you', await val('[name="cards[c1][field1]"]') === 'Asha' && await val('[name="cards[c1][field2]"]') === '' && await val('[name="cards[c2][field0]"]') === '');
  check('Lever: the AI-notetaker consent and the citizenship question are not answered', await br.js(`return [...document.querySelectorAll('input[type=radio]')].every(r => !r.checked);`) && lv.fields.find(f => /notetakers/.test(f.label))?.cls === 'agreement' && lv.fields.find(f => /citizen/.test(f.label))?.cls === 'left');
  check('Lever: the invisible hCaptcha div is not a check; Submit not clicked', !lv.gates.length && (await br.js('return window.__clicks.submit;')) === 0);

  await open('/f/ashby');
  const as = await agent('fill', { values: VALUES }); fillRates.ashby = rate('Ashby stand-in', as);
  check('Ashby: recognised; name, email, phone, LinkedIn and location filled', as.system === 'Ashby' && await val('#_systemfield_name') === 'Asha Verma' && await val('#_systemfield_email') === ME.email && await val('[type=tel]') === '+91 98765 43210' && await val('[id^="1a2b3c4d"]') === ME.linkedin && await val('#_systemfield_location') === 'Bengaluru, India');
  check('Ashby: yes/no buttons pressed (authorised: Yes, sponsorship: No)', (await br.js(`return [...document.querySelectorAll('._yesno_1')].map(g => [...g.querySelectorAll('button')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent).join()).join('|');`)) === 'Yes|No');
  check('Ashby: gender select and "Why Acme?" left; résumé pointed at; Submit not clicked', await val('#_systemfield_eeoc_gender') === 'Select...' && await val('textarea') === '' && by(as, 'Resume').status === 'file' && (await br.js('return window.__clicks.submit;')) === 0);

  await open('/f/workday');
  const wd = await agent('fill', { values: VALUES }); fillRates.workday = rate('Workday stand-in', wd);
  check('Workday: recognised; names, address, email and phone number filled', wd.system === 'Workday' && await val('#name--legalName--firstName') === 'Asha' && await val('#name--legalName--lastName') === 'Verma' && await val('#address--addressLine1') === '12 MG Road' && await val('#address--city') === 'Bengaluru' && await val('#address--postalCode') === '560001' && await val('#emailAddress--emailAddress') === ME.email);
  check('Workday: listbox buttons for country (India) and state (Karnataka) chosen; device type left alone', (await br.js(`return [document.getElementById('country--country').textContent, document.getElementById('address--countryRegion').textContent, document.getElementById('phoneNumber--phoneType').textContent].join('|');`)) === 'India|Karnataka|Select One');
  check('Workday: the dial-code search box is left for you, so the phone box gets the national number only', await val('#phoneNumber--phoneNumber') === '98765 43210' && by(wd, 'Country Phone Code').status === 'needs', await val('#phoneNumber--phoneNumber'));
  check('Workday: "How did you hear" search and "previously worked here" left for you; Save and Continue never clicked', by(wd, 'How Did You Hear').status === 'needs' && !(await br.js(`return [...document.querySelectorAll('input[type=radio]')].some(r => r.checked);`)) && (await br.js('return window.__clicks.next;')) === 0);
  check('no page threw an error', !br.errors.length, br.errors.slice(0, 3).join(' / '));

  // ------------------------------------------------------------------ the real panel and options page, with a stand-in chrome API
  const shot = async name => { const r = await br.send('Page.captureScreenshot', { format: 'png' }); const f = path.join(SHOTS, `${name}.png`); fs.writeFileSync(f, Buffer.from(r.result.data, 'base64')); return f; };
  const inPanel = expr => br.js(`const d = document.querySelector('#panel').contentDocument; ${expr}`);
  const inSite = expr => br.js(`const d = document.querySelector('#site').contentDocument; ${expr}`);
  const withDetails = encodeURIComponent(JSON.stringify({ details: { ...ME, phone: ME.phone }, profile: { name: 'Asha Verma', skills: ['Python'], yearsExp: 3, label: 'Me' } }));
  await br.goto(`${ORIGIN}/harness?fx=greenhouse&store=${withDetails}`);
  const ready = await br.waitFor(`document.querySelector('#panel').contentDocument?.querySelector('#fillNow')`, 15000);
  check('panel: on an application form it shows "Fill this form" as the one primary action', ready && (await inPanel(`return d.querySelectorAll('button.primary').length === 1 && d.querySelector('button.primary').id === 'fillNow' && /Application form/.test(d.querySelector('.fill-card').textContent);`)), await inPanel(`return d.querySelector('#main').innerText.slice(0, 300);`));
  check('panel: names the careers system and how much My details can answer', /Greenhouse/.test(await inPanel(`return d.querySelector('.fill-card .sub').textContent;`)), await inPanel(`return d.querySelector('.fill-card .sub').textContent;`));
  note('screenshot: panel on a form', await shot('panel-form'));
  await inPanel(`d.querySelector('#fillNow').click(); return 1;`);
  const filled = await br.waitFor(`/Filled \\d+ of \\d+/.test(document.querySelector('#panel').contentDocument.body.innerText)`, 20000);
  check('panel: after one click it says "Filled N of M on this page" and lists what needs you', filled && /Filled \d+ of \d+/.test(await inPanel(`return d.body.innerText;`)) && (await inPanel(`return d.querySelectorAll('.fill-list a').length;`)) >= 3, (await inPanel(`return d.querySelector('.big')?.textContent;`)));
  check('panel: the site was filled', (await inSite(`return d.querySelector('#first_name').value;`)) === 'Asha');
  check('panel: "attach your résumé here" is in the list', /Resume\/CV\s*·?\s*attach your résumé here/.test(await inPanel(`return d.querySelector('.fill-list').innerText.replace(/\\n/g, ' ');`)), await inPanel(`return d.querySelector('.fill-list').innerText.slice(0, 300);`));
  await inPanel(`[...d.querySelectorAll('.fill-list a')].find(a => /Why have you/.test(a.textContent)).click(); return 1;`); await sleep(400);
  check('panel: a link in the list puts the cursor in that field on the page', (await inSite(`return d.activeElement && d.activeElement.id;`)) === 'question_2', await inSite(`return d.activeElement && d.activeElement.id;`));
  const st1 = await br.js('return window.__store;');
  check('panel: the record is kept in extension storage with the page and its questions', st1.applications?.length === 1 && st1.applications[0].pages[0].fields.length >= 10 && st1.applications[0].system === 'Greenhouse' && !('h-captcha' in st1), `${st1.applications?.[0]?.pages?.[0]?.fields?.length} questions`);
  check('panel: "What this form asked" with Copy and Download', (await inPanel(`return !!d.querySelector('details.asked [data-copy]') && !!d.querySelector('details.asked [data-dl]');`)));
  check('panel: no storage key ever holds a sensitive value', !JSON.stringify(st1).match(/hunter2|secret-pass|4111/));
  await inPanel(`d.querySelector('details.asked').open = true; return 1;`);
  note('screenshot: panel after filling', await shot('panel-filled'));
  // you answer the notice period yourself... on Greenhouse there is none; use the plain form for the offer
  await br.goto(`${ORIGIN}/harness?fx=plain&store=${encodeURIComponent(JSON.stringify({ details: ME }))}`);
  await br.waitFor(`document.querySelector('#panel').contentDocument?.querySelector('#fillNow')`, 15000);
  await inPanel(`d.querySelector('#fillNow').click(); return 1;`);
  await br.waitFor(`/Filled \\d+ of/.test(document.querySelector('#panel').contentDocument.body.innerText)`, 20000);
  await br.js(`document.querySelector('#site').contentDocument.querySelector('#notice').focus(); return 1;`); await br.send('Input.insertText', { text: '30 days' }); await sleep(150);
  await br.js(`document.querySelector('#panel').src = '/ext/popup.html'; return 1;`);
  const offered = await br.waitFor(`document.querySelector('#panel').contentDocument?.querySelector('.fill-offer')`, 15000);
  check('panel: reopened after you typed a notice period, it offers one line: Remember ‘Notice period: 30 days’?', offered && /Remember ‘Notice period: 30 days’ for next time\?/.test(await inPanel(`return d.querySelector('.fill-offer').textContent;`)), offered ? await inPanel(`return d.querySelector('.fill-offer').textContent;`) : 'no offer');
  note('screenshot: the remember offer', await shot('panel-remember'));
  await inPanel(`d.querySelector('#offerYes').click(); return 1;`); await sleep(300);
  const st2 = await br.js('return window.__store;');
  check('panel: Yes saves it to My details; the record kept your typed value', st2.details.noticePeriod === '30 days' && st2.applications[0].pages[0].fields.find(f => f.kind === 'noticePeriod')?.value === '30 days');
  // a sign-in page
  await br.goto(`${ORIGIN}/harness?fx=login&store=${encodeURIComponent(JSON.stringify({ details: ME }))}`);
  const gated = await br.waitFor(`document.querySelector('#panel').contentDocument?.querySelector('.fill-gate')`, 15000);
  check('panel: on a sign-in page it says so politely and offers no Fill button', gated && /asking you to sign in/.test(await inPanel(`return d.querySelector('.fill-gate').textContent;`)) && !(await inPanel(`return !!d.querySelector('#fillNow');`)) && (await inSite(`return d.querySelector('#u').value;`)) === '');
  note('screenshot: panel on a sign-in page', await shot('panel-signin'));
  await br.goto(`${ORIGIN}/harness?fx=challenge&store=${encodeURIComponent(JSON.stringify({ details: ME }))}`);
  const chk = await br.waitFor(`document.querySelector('#panel').contentDocument?.querySelector('.fill-gate')`, 15000);
  check('panel: on a check page: "…asking you to complete a check. Do that, then click Fill this form."', chk && /complete a check\.\s*Do that, then click Fill this form\./.test(await inPanel(`return d.querySelector('.fill-gate').textContent;`)));
  await br.goto(`${ORIGIN}/harness?fx=embed&store=${encodeURIComponent(JSON.stringify({ details: ME }))}`);
  const emb = await br.waitFor(`document.querySelector('#panel').contentDocument?.querySelector('.fill-frame')`, 15000);
  check('panel: a form in another site’s frame: names the site and offers to open it on its own', emb && /job-boards\.greenhouse\.example/.test(await inPanel(`return d.querySelector('.fill-frame').textContent;`)));
  note('screenshot: panel with an unreachable frame', await shot('panel-frame'));
  // no details yet
  await br.goto(`${ORIGIN}/harness?fx=lever&store={}`);
  await br.waitFor(`document.querySelector('#panel').contentDocument?.querySelector('#addDetails')`, 15000);
  check('panel: with no details saved, the one primary action is "Add my details"', await inPanel(`return d.querySelector('button.primary')?.id === 'addDetails' && d.querySelectorAll('button.primary').length === 1;`));

  // options page
  await br.send('Emulation.setDeviceMetricsOverride', { width: 760, height: 2600, deviceScaleFactor: 1, mobile: false });
  await br.goto(`${ORIGIN}/ext/options.html?store=${encodeURIComponent(JSON.stringify({ profile: { name: 'Asha Verma', skills: ['Python', 'SQL'], yearsExp: 3, label: 'Me' }, details: { email: ME.email }, applications: st2.applications }))}`);
  await br.waitFor(`document.querySelector('#detailsForm input') && document.querySelector('#appList details')`, 10000);
  check('options: empty boxes are filled from the Lookout profile, saved at once with nothing to press, and say so; saved ones are kept', (await br.js(`return document.querySelector('[name=firstName]').value + '|' + document.querySelector('[name=lastName]').value + '|' + document.querySelector('[name=email]').value + '|' + document.querySelector('[name=yearsExp]').value;`)) === `Asha|Verma|${ME.email}|3` && /Taken from your Lookout profile and saved/.test(await br.js(`return document.querySelector('#prefillNote').textContent;`)) && await br.js(`return getComputedStyle(document.body).overflowY !== 'hidden' && getComputedStyle(document.documentElement).overflowY !== 'hidden';`));
  check('options: past applications are listed with the same view, Copy, Download and Delete', (await br.js(`return document.querySelectorAll('#appList details.asked').length === 1 && !!document.querySelector('#appList [data-del]');`)));
  await br.js(`document.querySelector('[name=phone]').value = '4111 1111 1111 1111'; document.querySelector('#saveDetails').click(); return 1;`); await sleep(300);
  check('options: Save refuses a card number typed into a box, and says why', /looks like a card, bank or ID number/.test(await br.js(`return document.querySelector('#detailsMsg').textContent;`)) && !(await br.js('return window.__store.details.phone;')) && (await br.js('return window.__store.details.firstName;')) === 'Asha', await br.js(`return document.querySelector('#detailsMsg').textContent;`));
  await br.js(`document.querySelector('#appList details').open = true; return 1;`);
  check('options: My details has every group and only the kinds that may be saved', (await br.js(`return [...document.querySelectorAll('h3.grp')].map(h => h.textContent).join('|');`)) === 'Name|Contact|Address|Links|Work|Work authorisation|Education|Other' && (await br.js(`return document.querySelectorAll('#detailsForm [name]').length;`)) === STORABLE.length && !(await br.js(`return !!document.querySelector('#detailsForm [name=password], #detailsForm [name=dob], #detailsForm [name=gender], #detailsForm [name=govId]');`)));
  check('options: says plainly where it is kept and that it is not encrypted', /On this computer only/.test(await br.js('return document.body.innerText;')) && /does not encrypt it/.test(await br.js('return document.body.innerText;')));
  note('screenshot: options page', await shot('options'));
  // paired and Lookout answering: what Lookout decides is shown, not typed here
  await br.goto(`${ORIGIN}/ext/options.html?store=${encodeURIComponent(JSON.stringify({ key: 'pairing-key', port: Number(new URL(ORIGIN).port), details: { email: 'old@example.com', city: 'Pune' }, applications: st2.applications }))}`);
  await br.waitFor(`document.querySelector('[name=github]')?.readOnly`, 10000);
  const own = await br.js(`const o = {}; for (const k of ['email', 'github', 'portfolio', 'city', 'phone']) { const e = document.querySelector('[name=' + k + ']'); o[k] = [e.value, e.readOnly, /From Lookout/.test(e.closest('label').textContent)]; } return o;`);
  check('options, paired: email and GitHub come from Lookout, are not typed here, and say where to change them; the empty Website says GitHub is used; the rest is typed here', own.email.join() === `${ME.email},true,true` && own.github.join() === `${ME.github},true,true` && own.portfolio.join() === ',false,false' && own.city.join() === 'Pune,false,false' && own.phone.join() === ',false,false' && /forms get your GitHub address/.test(await br.js(`return document.querySelector('[name=portfolio]').closest('label').textContent;`)), JSON.stringify(own));
  await br.js(`document.querySelector('#saveDetails').click(); return 1;`); await sleep(300);
  check('...and Save keeps them', (await br.js('return window.__store.details.github;')) === ME.github && (await br.js('return window.__store.details.email;')) === ME.email && (await br.js('return window.__store.details.city;')) === 'Pune');
  note('screenshot: options page, paired', await shot('options-paired'));
  await br.js(`document.querySelector('[name=key]').form.requestSubmit(); return 1;`); await sleep(800);
  const copy = await br.js('return window.__store.profile;');
  check('options: pairing keeps a copy of the name, skills and years only, never the contact details or countries (as PRIVACY.md says)', copy?.name === 'Asha Verma' && copy.skills.join() === 'Python' && copy.yearsExp === 3 && !Object.keys(copy).some(k => !['label', 'name', 'skills', 'strength', 'yearsExp'].includes(k)), JSON.stringify(copy));
  await br.js(`window.__store.key = 'pairing-key'; document.querySelector('#removeAll').click(); return 1;`); await sleep(300);
  const st3 = await br.js('return window.__store;');
  check('options: Remove everything deletes My details and every record; pairing stays', !st3.details && !st3.applications && !st3.declined && st3.key === 'pairing-key' && (await br.js(`return document.querySelector('#appList').textContent;`)).includes('None yet'), Object.keys(st3).join(','));

  // ------------------------------------------------------------------ acting by itself (extension/autoapply.js)
  // The core background.js runs when a tab finishes loading, driven here in a page: the "tab" is a frame, the browser's
  // executeScript runs the reader in it, and a stand-in Lookout (LK) answers and keeps every report.
  await br.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const APP1 = (fx, mode = 'send', extra = {}) => ({ id: 'ap1', title: 'Software Engineer', company: 'Acme', url: `${ORIGIN}/f/${fx}`, host: '127.0.0.1', mode, state: 'sending', openedAt: new Date().toISOString(), ...extra });
  const PREP = (answers = [{ question: 'Why do you want to work at Acme?', answer: 'Your tools are the ones I used in my internship.' }], mode = 'send') => ({ id: 'ap1', jobId: 'job1', title: 'Software Engineer', company: 'Acme', by: 'Claude Code', answers, coverLetter: '', state: 'sending', submit: mode === 'send', mode, files: { cv: { url: '/api/ext/file?id=ap1&kind=cv', name: 'Asha-Verma-CV.pdf' }, coverLetter: null } });
  const final = s => ['sent', 'filled', 'needs'].includes(s);
  const autoRun = async (fx, apps, prepared, until = r => final(r.state), ms = 40000) => {
    Object.assign(LK, { apps, prepared, calls: [], reports: [] });
    await br.goto(`${ORIGIN}/autoharness?fx=${encodeURIComponent('/f/' + fx)}`);
    const t0 = Date.now(); while (Date.now() - t0 < ms && !LK.reports.some(until)) await sleep(250);
    return LK.reports.find(until) || null;
  };
  const inTab = expr => br.js(`const d = document.querySelector('#site').contentDocument; const win = document.querySelector('#site').contentWindow; ${expr}`);
  const states = () => LK.reports.map(r => r.state + (r.kind ? `:${r.kind}` : '')).join(' > ');

  // (a) Apply for me: fills, attaches the CV, presses Submit once, sees the confirmation, reports sent with the record
  const a1 = await autoRun('auto-gh', [APP1('auto-gh')], PREP());
  const a1rec = LK.reports.filter(r => r.record).pop()?.record;
  const a1f = a1rec?.pages?.[0]?.fields || [];
  check('acting by itself, Apply for me: the form is filled, the CV attached, Submit pressed once, the confirmation seen, and Lookout told "sent"', a1?.state === 'sent' && a1.by === 'extension' && LK.reports[0].state === 'sending' && (await inTab('return win.__pressed;')) === 1 && /^Asha-Verma-CV\.pdf:\d+$/.test(await inTab('return win.__sentFile;')), `${states()} | pressed ${await inTab('return win.__pressed;')} | file ${await inTab('return win.__sentFile;')}`);
  check('...the record sent to Lookout has what the page asked and what was entered: names, email, the prepared answer, the résumé file', a1f.some(f => f.kind === 'firstName' && f.value === 'Asha' && f.filled) && a1f.some(f => /Why do you want/.test(f.label) && /Your tools/.test(f.value) && f.filled) && a1f.some(f => f.kind === 'resume' && /Asha-Verma-CV\.pdf/.test(f.value)) && a1f.every(f => 'recorded' in f && 'required' in f), JSON.stringify(a1f).slice(0, 400));
  check('...the page\'s address went to Lookout only after its site matched an application, and the record is kept in this browser too', LK.calls.some(c => c.startsWith('/api/ext/prepared?url=' + encodeURIComponent(`${ORIGIN}/f/auto-gh`))) && LK.calls.findIndex(c => c.startsWith('/api/ext/sending')) < LK.calls.findIndex(c => c.startsWith('/api/ext/prepared')) && (await br.js('return window.__store.applications?.length;')) === 1, LK.calls.slice(0, 4).join(' | '));
  check('...a line at the top of the page says what happened, in the page\'s flow (not over its fields)', /Sent by Lookout/.test(await inTab(`return d.querySelector('#lookout-banner')?.textContent || '';`)) && (await inTab(`return getComputedStyle(d.querySelector('#lookout-banner')).position;`)) !== 'fixed' && (await inTab(`return d.body.firstElementChild.id;`)) === 'lookout-banner');
  note('screenshot: sent by the extension', await shot('auto-sent'));

  // (b) Ask me first: filled, never pressed
  const b1 = await autoRun('auto-gh', [APP1('auto-gh', 'fill only')], PREP(undefined, 'fill only'));
  check('acting by itself, Ask me first: everything filled and the CV attached, Submit not pressed, Lookout told "filled", and the page says to check it and press Submit', b1?.state === 'filled' && (await inTab('return win.__pressed;')) === 0 && (await inTab(`return d.querySelector('#resume').files.length;`)) === 1 && (await inTab(`return d.querySelector('#question_1').value;`)).startsWith('Your tools') && /Filled by Lookout\. Check it and press Submit\./.test(await inTab(`return d.querySelector('#lookout-banner')?.textContent || '';`)), `${states()} | pressed ${await inTab('return win.__pressed;')}`);
  note('screenshot: filled, for the person to send', await shot('auto-filled'));

  // (b2) the cover letter: in its own file box, and not a second time when the form has a text box for it
  const withLetter = { ...PREP(undefined, 'fill only'), coverLetter: 'Dear Acme team, I built a service.' }; withLetter.files = { ...withLetter.files, coverLetter: { url: '/api/ext/file?id=ap1&kind=cover', name: 'Asha-Verma-Cover-Letter.pdf' } };
  const boxes = `return [d.querySelector('#resume').files[0]?.name, d.querySelector('#cover').files[0]?.name, d.querySelector('#covertext')?.value].join('|');`;
  await autoRun('auto-cover', [APP1('auto-cover', 'fill only')], withLetter); const ltBox = await inTab(boxes);
  await autoRun('auto-cover2', [APP1('auto-cover2', 'fill only')], withLetter); const ltText = await inTab(boxes);
  await autoRun('auto-cover', [APP1('auto-cover', 'fill only')], PREP(undefined, 'fill only')); const ltNone = await inTab(boxes);
  check('acting by itself: the cover letter goes in its file box, not twice when there is a text box for it, and never the CV in its place', ltBox === 'Asha-Verma-CV.pdf|Asha-Verma-Cover-Letter.pdf|' && ltText === 'Asha-Verma-CV.pdf||Dear Acme team, I built a service.' && ltNone === 'Asha-Verma-CV.pdf||', [ltBox, ltText, ltNone].join(' / '));

  // (c) a required question with no prepared answer
  const c1 = await autoRun('auto-gh', [APP1('auto-gh')], PREP([]));
  check('acting by itself: a required question with no answer stops it with "needs you", naming the question; Submit not pressed', c1?.state === 'needs' && c1.kind === 'questions' && c1.questions?.includes('Why do you want to work at Acme?') && /1 required question on this form needs you: Why do you want to work at Acme\?/.test(c1.reason) && (await inTab('return win.__pressed;')) === 0, `${states()} | ${c1?.reason}`);

  // (d) a sign-in first: it waits, then carries on by itself once the person is through
  const d1 = await autoRun('auto-login', [APP1('auto-gh')], PREP(), r => r.state === 'needs');
  const d1pw = await inTab(`return d.querySelector('#pw').value;`); const d1bar = await inTab(`return d.querySelector('#lookout-banner')?.textContent || '';`);
  check('acting by itself: on a sign-in page it says "sign in on this page, then Lookout carries on by itself", here and on the page, and types nothing', d1?.kind === 'signin' && d1.reason === 'Sign in on this page, then Lookout carries on by itself.' && /Sign in on this page/.test(d1bar) && d1pw === '' && (await inTab(`return d.querySelector('#u').value;`)) === '', `${states()} | ${d1bar}`);
  await br.js(`document.querySelector('#site').src = '/f/auto-gh'; return 1;`); // the person signed in, and the site took them to the form
  const t1 = Date.now(); while (Date.now() - t1 < 40000 && !LK.reports.some(r => r.state === 'sent')) await sleep(250);
  check('...and after the sign-in it carries on by itself: filled, sent', LK.reports.some(r => r.state === 'sent') && LK.reports.findIndex(r => r.state === 'needs') < LK.reports.findIndex(r => r.state === 'sent') && (await inTab('return win.__pressed;')) === 1, states());

  // (e) a check (CAPTCHA-style): never touched
  const e1 = await autoRun('auto-check', [APP1('auto-gh')], PREP());
  await sleep(1500);
  check('acting by itself: a "verify you are human" page: "complete the check on this page", the check never pressed, nothing filled or sent', e1?.kind === 'check' && e1.reason === 'Complete the check on this page, then Lookout carries on by itself.' && (await inTab('return win.__checkClicks;')) === 0 && !LK.reports.some(r => r.state === 'sent' || r.state === 'sending'), states());

  // (f) the form answers with an error after Submit
  const f1 = await autoRun('auto-err', [APP1('auto-err')], PREP());
  check('acting by itself: an error after Submit stops it with "needs you" and the form\'s own words; Submit pressed once only', f1?.state === 'needs' && f1.kind === 'error' && /Phone number: enter a valid phone number/.test(f1.reason) && (await inTab('return win.__pressed;')) === 1, `${states()} | ${f1?.reason}`);

  // (g) a site that is not one of Lookout's applications: nothing is read, nothing about the page leaves the browser
  Object.assign(LK, { apps: [{ ...APP1('x'), url: 'https://jobs.example/apply/1', host: 'jobs.example' }], prepared: PREP(), calls: [], reports: [] });
  await br.goto(`${ORIGIN}/autoharness?fx=${encodeURIComponent('/f/auto-gh')}`); await br.waitFor('window.__loads >= 1', 10000); await sleep(2500);
  check('acting by itself: on a site that is not in Lookout\'s list nothing is read and nothing is sent to Lookout but the question "which applications?"', LK.calls.length >= 1 && LK.calls.every(c => c.startsWith('/api/ext/sending')) && !LK.reports.length && (await inTab('return win.__lookoutForm === undefined && !d.querySelector("#lookout-banner") && d.querySelector("#first_name").value === "";')), LK.calls.join(' | '));

  // (h) a posting with one Apply link: pressed once, then the form is filled and sent
  const h1 = await autoRun('auto-post', [APP1('auto-post')], PREP());
  check('acting by itself: on the posting it presses its one "Apply for this job" link, then fills and sends the form', h1?.state === 'sent' && (await inTab('return win.location.pathname;')) === '/f/auto-gh' && (await inTab('return win.__pressed;')) === 1, `${states()} | ${await inTab('return win.location.pathname;')}`);
  check('no page threw an error while the extension acted by itself', !br.errors.length, br.errors.slice(0, 3).join(' / '));
} catch (e) {
  check('the test run itself', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  const outside = br.outside.filter(u => !/^https:\/\/(www\.google\.com\/recaptcha|challenges\.cloudflare\.com|newassets\.hcaptcha\.com|challenge\.madeup-captcha\.test|job-boards\.greenhouse\.example)\//.test(u) && !/^http:\/\/127\.0\.0\.1:4173\//.test(u));
  check('no request left this computer except the refused, never-loaded CAPTCHA and embed addresses and the panel asking for Lookout on its usual port', !outside.length, outside.slice(0, 5).join(' '));
  await br.close(); server.close();
}
note('fill rates', Object.entries(fillRates).map(([k, v]) => `${k} ${v.f}/${v.n}`).join(', '));
note('screenshots', SHOTS);
process.exitCode = done() ? 1 : 0;
