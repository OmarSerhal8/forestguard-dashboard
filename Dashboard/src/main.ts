import { bootstrapApplication } from '@angular/platform-browser';
import { Dashboard } from './dashboard';

bootstrapApplication(Dashboard).catch((error: unknown) => console.error(error));
