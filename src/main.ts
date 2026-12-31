import './styles/main.css';
import { ShowDirector } from './core/ShowDirector';

const root = document.getElementById('canvas-root');
if (!root) {
  throw new Error('Could not find #canvas-root');
}

const director = new ShowDirector(root);

window.addEventListener('beforeunload', () => {
  director.dispose();
});
