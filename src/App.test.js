import { render, screen } from '@testing-library/react';
import App from './App';

test('renders the quiz app shell', () => {
  render(<App />);
  expect(screen.getByText(/entrenador de preguntas ope/i)).toBeInTheDocument();
  expect(screen.getByText(/preguntas cargadas/i)).toBeInTheDocument();
  expect(screen.getByText(/guardar/i)).toBeInTheDocument();
});
