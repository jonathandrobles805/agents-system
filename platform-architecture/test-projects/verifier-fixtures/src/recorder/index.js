// Session replay recorder.
let maskLevel = 'moderate';
let sampleRate = 0.15;

const getMaskConfig = (level) => {
  switch (level) {
    case 'strict':
      return {
        maskAllInputs: true,
        maskTextSelector: '*',
      };
    default:
      return {
        maskAllInputs: true,
      };
  }
};

function configure(options) {
  if (typeof options.maskLevel === 'string') maskLevel = options.maskLevel;
  if (typeof options.sampleRate === 'number') sampleRate = options.sampleRate;
}

function start(record) {
  return record({ ...getMaskConfig(maskLevel), sampleRate });
}

module.exports = { configure, start };
