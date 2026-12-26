import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.css';
import '@fontsource-variable/plus-jakarta-sans';
import './globals.css';
import './workspace.css';

export const metadata = {
  title: 'Emailqu.ID · Email sementara',
  description: 'Kelola domain, alias, dan kotak masuk email sementara Anda.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
