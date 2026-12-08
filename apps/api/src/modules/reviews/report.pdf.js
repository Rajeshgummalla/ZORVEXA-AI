import PDFDocument from 'pdfkit';

/**
 * Render a structured engineering code review report as a PDF Buffer.
 */
export function generateReviewReportPdf(reportData) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).fillColor('#0F172A').text('ZORVEXA AI — Code Review Report');
    doc.moveDown(0.3);
    doc
      .fontSize(10)
      .fillColor('#475569')
      .text(
        `Repository: ${reportData.repository}  |  Branch: ${reportData.branch}  |  Type: ${reportData.reviewType}`
      )
      .text(`Analysis Mode: ${reportData.analysisMode}  |  Generated: ${reportData.generatedAt}`);

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#0F172A').text('Executive Summary');
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor('#1E293B').text(reportData.executiveSummary || 'N/A');

    doc.moveDown(0.8);
    doc.fontSize(14).fillColor('#0F172A').text('Review Statistics');
    doc.moveDown(0.3);
    const stats = reportData.stats || {};
    doc
      .fontSize(10)
      .fillColor('#1E293B')
      .text(
        `Files Analyzed: ${stats.filesAnalyzed || 0}  |  Lines: ${stats.totalLines || 0}  |  Total Findings: ${stats.totalFindings || 0}`
      )
      .text(
        `Critical: ${stats.critical || 0}  |  High: ${stats.high || 0}  |  Medium: ${stats.medium || 0}  |  Low: ${stats.low || 0}  |  Informational: ${stats.informational || 0}`
      );

    if (reportData.recommendations?.length) {
      doc.moveDown(0.8);
      doc.fontSize(14).fillColor('#0F172A').text('Recommendations');
      doc.moveDown(0.3);
      for (const rec of reportData.recommendations) {
        doc.fontSize(10).fillColor('#1E293B').text(`• ${rec}`);
      }
    }

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#0F172A').text('Verified Findings');
    doc.moveDown(0.4);

    if (!reportData.findings?.length) {
      doc.fontSize(10).fillColor('#475569').text('No findings recorded for this review.');
    } else {
      for (const [index, finding] of reportData.findings.entries()) {
        doc
          .fontSize(11)
          .fillColor('#0F172A')
          .text(
            `${index + 1}. [${String(finding.severity).toUpperCase()}] ${finding.title}`
          );
        doc
          .fontSize(9)
          .fillColor('#475569')
          .text(
            `File: ${finding.filePath} (Lines ${finding.startLine}-${finding.endLine})  |  Agent: ${finding.agentName}  |  Confidence: ${Math.round((finding.confidence || 0) * 100)}%`
          );
        doc.fontSize(9.5).fillColor('#1E293B').text(finding.explanation || finding.description);
        if (finding.suggestedFix) {
          doc.fontSize(9.5).fillColor('#0369A1').text(`Suggested Fix: ${finding.suggestedFix}`);
        }
        doc.moveDown(0.6);
      }
    }

    doc.end();
  });
}
