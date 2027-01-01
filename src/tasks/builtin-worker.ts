import {exposeTasks} from '../worker-kit.js';
import {builtinTasks} from './builtin-tasks.js';
import {imageTasks} from './image-tasks.js';
import {numberTasks} from './number-tasks.js';

exposeTasks({...builtinTasks, ...imageTasks, ...numberTasks});
