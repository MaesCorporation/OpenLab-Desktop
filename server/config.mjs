// Product identity, read from openlab.config.json (single source of truth).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {{name:string,id:string,appId:string,dataDirName:string,databaseFile:string,envPrefix:string,defaultPort:number,legacy:{dataDirNames:string[],appDataFolders:string[],homeFolders:string[],databaseFiles:string[]}}} */
export const APP = JSON.parse(fs.readFileSync(path.join(here, '..', 'openlab.config.json'), 'utf-8'));

/** Reads `<PREFIX>NAME` from the environment (e.g. OPENLAB_PORT). */
export function env(name) {
  return process.env[`${APP.envPrefix}${name}`];
}
