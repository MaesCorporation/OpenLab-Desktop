// The catalogue of the specialists: one file each. To add one, write its file and put it at the end of this list.
// `gives`: the result expected of it, in one sentence. `words`: two or three English words of its trade, for the public
// catalogues of skills and MCP servers; never the subject of a study.
// `aka`: other names people give it, so that nothing is created twice. Never sent to a model.
import environment from './environment.mjs';
import finance from './finance.mjs';
import law from './law.mjs';
import health from './health.mjs';
import marketing from './marketing.mjs';
import property from './property.mjs';
import jobs from './jobs.mjs';
import security from './security.mjs';
import education from './education.mjs';
import technology from './technology.mjs';
import history from './history.mjs';
import creation from './creation.mjs';
import language from './language.mjs';
import designer from './designer.mjs';
import developer from './developer.mjs';
import statistician from './statistician.mjs';
import fieldwork from './fieldwork.mjs';
import buyer from './buyer.mjs';
import requirements from './requirements.mjs';

/** In the order of the screen. */
const ALL = {
  environment,
  finance,
  law,
  health,
  marketing,
  property,
  jobs,
  security,
  education,
  technology,
  history,
  creation,
  language,
  designer,
  developer,
  statistician,
  fieldwork,
  buyer,
  requirements,
};

export const experts = () => Object.fromEntries(Object.entries(ALL).map(([id, card]) => [id, (({ aka: _aka, ...shown }) => shown)(card())]));
export const akaOf = (id) => ALL[id]?.().aka || [];
