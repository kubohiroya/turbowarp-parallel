import {exposeTasks} from '../worker-kit.js';
import {builtinTasks} from './builtin-tasks.js';

exposeTasks(builtinTasks);
