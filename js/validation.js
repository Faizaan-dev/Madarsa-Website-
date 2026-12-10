window.NQA_VALIDATION = (() => {
  function setError(field, message) {
    const group = field.closest('.form-group');
    const error = group?.querySelector('.form-error');
    field.classList.toggle('is-invalid', Boolean(message));
    field.setAttribute('aria-invalid', String(Boolean(message)));
    if (error) error.textContent = message || '';
  }

  function validateField(field) {
    if (!field || field.disabled) return true;
    const value = (field.value || '').trim();
    let message = '';
    if (field.type === 'checkbox') {
      if (field.required && !field.checked) message = 'Consent is required.';
    } else if (field.required && !value) {
      message = 'This field is required.';
    } else if (field.type === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      message = 'Enter a valid email address.';
    } else if (field.type === 'tel' && value && value.replace(/\D/g, '').length < 10) {
      message = 'Enter at least 10 digits.';
    } else if (field.type === 'number' && field.required && Number(value) < Number(field.min || 1)) {
      message = 'Enter a valid amount.';
    }
    setError(field, message);
    return !message;
  }

  function validateForm(form) {
    if (!form) return false;
    const fields = [...form.querySelectorAll('input, select, textarea')];
    const valid = fields.every(validateField);
    if (!valid) {
      fields.find((f) => f.classList.contains('is-invalid'))?.focus();
    }
    return valid;
  }

  function bindBlurValidation(form) {
    if (!form) return;
    form.querySelectorAll('input, select, textarea').forEach((field) => {
      field.addEventListener('blur', () => validateField(field));
      field.addEventListener('change', () => validateField(field));
    });
  }

  function init() {
    document.querySelectorAll('form').forEach(bindBlurValidation);
  }

  return { init, validateField, validateForm, bindBlurValidation, setError };
})();
